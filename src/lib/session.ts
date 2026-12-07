import { keyboardInput, RESEND_MS, sendDue, stick } from './controls';
import { interpolate } from './interpolate';
import { Prediction, lagFrom } from './predict';
import { OwnShots } from './shots';
import {
    FLAG,
    FRAME_LINK_UP,
    PROTOCOL_VERSION,
    decodeFrame,
    encodeInput,
    encodeJoin,
    encodePing,
    parseServerMessage,
    type Bullet,
    type Frame,
    type Input,
    type ServerMessage,
} from './protocol';
import { draw } from './render';

const FRAME_MS = 50;
const BULLET_SPEED = 900;
const POWER_UP_SECONDS = 8;
/** How often the round trip is timed. */
const PING_MS = 1000;
/** How many round trips the lag estimate keeps. */
const PING_SAMPLES = 5;
export const STICK_RADIUS = 56;

export type Status = 'connecting' | 'playing' | 'reconnecting' | 'outdated';

export interface Hud {
    hp: number;
    score: number;
    special: number;
    respawn: number;
    linkUp: boolean;
    speedLeft: number;
    rapidLeft: number;
}

/** A thumb on a touch stick, relative to where it landed. */
export interface Thumb {
    id: number;
    originX: number;
    originY: number;
    dx: number;
    dy: number;
}

/** What the player is pressing. The page's listeners and the touch controls write it, and the
 * session reads it. */
export interface Controls {
    keys: Set<string>;
    firing: boolean;
    move: Thumb | null;
    aim: Thumb | null;
    special: boolean;
}

export interface Events {
    status(status: Status, notice: string): void;
    hud(hud: Hud): void;
    message(message: ServerMessage): void;
}

export function newControls(): Controls {
    return { keys: new Set(), firing: false, move: null, aim: null, special: false };
}

/** Lets go of everything, for when the page loses focus and would never see the key or finger lift. */
export function release(controls: Controls): void {
    controls.keys.clear();
    controls.firing = false;
    controls.move = null;
    controls.aim = null;
    controls.special = false;
}

/**
 * Plays one game on `url` until the returned stop function runs: joins as `name`, reconnects with
 * backoff, draws every animation frame on `canvas`, and sends the controls whenever they change.
 */
export function play(
    url: string,
    name: string,
    canvas: HTMLCanvasElement,
    controls: Controls,
    touch: boolean,
    events: Events,
): () => void {
    const ctx = canvas.getContext('2d')!;
    let socket: WebSocket | null = null;
    let stopped = false;
    let retryIn = 1000;
    let retryTimer = 0;
    let me = 0;
    let previous: Frame | null = null;
    let latest: Frame | null = null;
    let latestAt = 0;
    let lastSent: Uint8Array | null = null;
    let lastSentAt = 0;
    let aimAngle = 0;
    let effects = { speedSince: 0, rapidSince: 0 };
    let prediction = new Prediction();
    let shots = new OwnShots();
    let pings: number[] = [];
    let pingSentAt = 0;
    let pongAt = 0;

    function connect() {
        me = 0;
        previous = latest = null;
        lastSent = null;
        prediction = new Prediction();
        shots = new OwnShots();
        pings = [];
        pingSentAt = pongAt = 0;
        socket = new WebSocket(url);
        socket.binaryType = 'arraybuffer';
        socket.onopen = () => socket?.send(encodeJoin(name));
        socket.onmessage = (event) => {
            try {
                receive(event.data);
            } catch {
                // A malformed or newer message is skipped; the next frame carries the full state again.
            }
        };
        socket.onclose = (event) => {
            if (stopped) {
                return;
            }
            // The server explains refusals in the close reason, such as a full arena.
            events.status('reconnecting', event.reason);
            retryTimer = window.setTimeout(connect, retryIn);
            retryIn = Math.min(retryIn * 2, 10_000);
        };
    }

    function receive(data: ArrayBuffer | string) {
        if (data instanceof ArrayBuffer) {
            previous = latest;
            latest = decodeFrame(data);
            latestAt = performance.now();
            predict(latest);
            const self = latest.players[0];
            shots.update(
                latest.bullets,
                me >>> 31,
                self,
                prediction.started ? { x: prediction.x - self.x, y: prediction.y - self.y } : { x: 0, y: 0 },
                previous ? Math.max(latest.tick - previous.tick, 1) : 1,
                latestAt,
            );
            return;
        }
        const message = parseServerMessage(data);
        if (message.type === 'pong' && pingSentAt) {
            pongAt = performance.now();
            pings = [...pings, pongAt - pingSentAt].slice(-PING_SAMPLES);
            pingSentAt = 0;
            return;
        }
        if (message.type === 'welcome') {
            if (message.protocol !== PROTOCOL_VERSION) {
                stopped = true;
                socket?.close();
                events.status('outdated', '');
                return;
            }
            me = message.id;
            retryIn = 1000;
            events.status('playing', '');
        }
        events.message(message);
    }

    /** Corrects the prediction with the frame's position for this player, once the round trip is
     * known. A dead player starts over from the server's position when they respawn. */
    function predict(frame: Frame) {
        const self = frame.players[0];
        const lag = lagFrom(pings);
        if (!self || self.hp === 0 || lag === null) {
            prediction = new Prediction();
            return;
        }
        prediction.correct(self.x, self.y, latestAt, lag);
    }

    function ping() {
        const now = performance.now();
        if (socket?.readyState === WebSocket.OPEN && me && !pingSentAt && now - pongAt >= PING_MS) {
            socket.send(encodePing());
            pingSentAt = now;
        }
    }

    function input(): Input {
        if (!touch) {
            return keyboardInput(controls.keys, aimAngle, controls.firing);
        }
        const move = controls.move ? stick(controls.move.dx, controls.move.dy, STICK_RADIUS) : null;
        const aim = controls.aim ? stick(controls.aim.dx, controls.aim.dy, STICK_RADIUS) : null;
        // Aim stays where the thumb last pointed after it lifts.
        if (aim && aim.power > 0) {
            aimAngle = aim.angle;
        }

        return {
            fire: (aim?.power ?? 0) > 0,
            special: controls.special,
            moveAngle: move?.angle ?? 0,
            movePower: move?.power ?? 0,
            aimAngle,
        };
    }

    function send(current: Input, force = false) {
        if (socket?.readyState !== WebSocket.OPEN || !me) {
            return;
        }
        const bytes = encodeInput(current);
        const now = performance.now();
        if (force || sendDue(lastSent, bytes, now - lastSentAt)) {
            socket.send(bytes);
            lastSent = bytes;
            lastSentAt = now;
        }
    }

    let animation = 0;
    function render(now: number) {
        animation = requestAnimationFrame(render);
        const current = input();
        send(current);
        if (!latest) {
            return;
        }
        const self = latest.players[0];
        if (prediction.started && self) {
            prediction.advance(now, current.moveAngle, current.movePower, (self.flags & FLAG.speed) !== 0);
        }
        const ticks = previous ? Math.max(latest.tick - previous.tick, 1) : 1;
        const t = Math.min((now - latestAt) / (FRAME_MS * ticks), 1);
        const interpolated = previous ? interpolate(previous, latest, t) : latest.players;
        // You walk and aim at once, as predicted here, not a round trip later when the server confirms it.
        const players = interpolated.map((player) =>
            player.id !== me
                ? player
                : prediction.started
                  ? { ...player, x: prediction.x, y: prediction.y, angle: aimAngle }
                  : { ...player, angle: aimAngle },
        );
        const bullets = shots.shift(trailing(latest.bullets, t), now);
        draw(ctx, canvas, { players, bullets, powerUps: latest.powerUps, me, now });
    }

    // Frames stop in hidden tabs, so input that must go out now (a release) and the keepalive use a timer too.
    const sender = window.setInterval(() => {
        send(input());
        ping();
    }, RESEND_MS);

    // The HUD changes at most ten times a second, so React re-renders that often, not every frame.
    const hudTimer = window.setInterval(() => {
        const self = latest?.players[0];
        if (!latest || !self) {
            return;
        }
        const now = performance.now();
        effects = {
            speedSince: self.flags & FLAG.speed ? effects.speedSince || now : 0,
            rapidSince: self.flags & FLAG.rapid ? effects.rapidSince || now : 0,
        };
        const left = (since: number) => (since ? Math.max(POWER_UP_SECONDS - (now - since) / 1000, 0) : 0);
        events.hud({
            hp: latest.respawn ? 0 : self.hp,
            score: latest.score,
            special: latest.special / 10,
            respawn: latest.respawn / 10,
            linkUp: (latest.flags & FRAME_LINK_UP) !== 0,
            speedLeft: left(effects.speedSince),
            rapidLeft: left(effects.rapidSince),
        });
    }, 100);

    const listeners: [EventTarget, string, (event: never) => void][] = [
        [window, 'keydown', (event: KeyboardEvent) => onKey(event, true)],
        [window, 'keyup', (event: KeyboardEvent) => onKey(event, false)],
        [window, 'pointermove', onMouseMove],
        [canvas, 'pointerdown', (event: PointerEvent) => onMouseButton(event, true)],
        [window, 'pointerup', (event: PointerEvent) => onMouseButton(event, false)],
        [window, 'blur', letGo],
        [document, 'visibilitychange', () => document.hidden && letGo()],
    ];

    function onKey(event: KeyboardEvent, down: boolean) {
        if (event.target instanceof HTMLInputElement) {
            return;
        }
        // macOS sends no keyup for a letter released while Cmd is held, so Cmd lets go of everything.
        if (event.key === 'Meta') {
            controls.keys.clear();
        } else if (down) {
            controls.keys.add(event.code);
        } else {
            controls.keys.delete(event.code);
        }
        if (event.code === 'Space' || event.code.startsWith('Arrow')) {
            event.preventDefault();
        }
    }

    function onMouseMove(event: PointerEvent) {
        if (event.pointerType === 'mouse') {
            const rect = canvas.getBoundingClientRect();
            aimAngle = Math.atan2(
                event.clientY - rect.top - rect.height / 2,
                event.clientX - rect.left - rect.width / 2,
            );
        }
    }

    function onMouseButton(event: PointerEvent, down: boolean) {
        if (event.pointerType === 'mouse' && event.button === 0) {
            controls.firing = down;
        }
    }

    function letGo() {
        release(controls);
        send(input(), true);
    }

    events.status('connecting', '');
    for (const [target, type, listener] of listeners) {
        target.addEventListener(type, listener as EventListener);
    }
    animation = requestAnimationFrame(render);
    connect();

    return () => {
        stopped = true;
        socket?.close();
        cancelAnimationFrame(animation);
        window.clearInterval(sender);
        window.clearInterval(hudTimer);
        window.clearTimeout(retryTimer);
        for (const [target, type, listener] of listeners) {
            target.removeEventListener(type, listener as EventListener);
        }
    };
}

/** Bullets moved back to where they were when the interpolated players stood, so shots leave the barrel. */
function trailing(bullets: Bullet[], t: number): Bullet[] {
    const back = (BULLET_SPEED * (1 - t) * FRAME_MS) / 1000;

    return bullets.map((bullet) => ({
        ...bullet,
        x: bullet.x - Math.cos(bullet.angle) * back,
        y: bullet.y - Math.sin(bullet.angle) * back,
    }));
}
