import { MAP_SIZE, arenaFor, type Arena } from './arenas';
import { busiest, clampCamera, viewDue, viewOf, type Camera } from './camera';
import { interpolate } from './interpolate';
import {
    PROTOCOL_VERSION,
    decodeBinary,
    encodeView,
    parseServerMessage,
    type Battle,
    type Bullet,
    type Frame,
    type Minimap,
    type View,
} from './protocol';
import { COLORS, arenaLook, draw, fit, zoom } from './render';

/** Servers send 10 frames a second. */
const FRAME_MS = 100;
const BULLET_SPEED = 900;

export type Status = 'connecting' | 'watching' | 'reconnecting' | 'outdated';

export interface Events {
    status(status: Status, notice: string): void;
    battle(battle: Battle): void;
}

export interface Canvases {
    map: HTMLCanvasElement;
    minimap: HTMLCanvasElement;
}

/** The camera the page moves. `moved` is set once the viewer looks around, and `follow` is the
 * ID of a troop to keep in the middle while it is alive. */
export type WatchCamera = Camera & { moved?: boolean; follow?: number };

/**
 * Watches the battle on `url` until the returned stop function runs: reconnects with backoff,
 * draws every animation frame around `camera`, which the page moves, and tells the server which
 * part of the map is on screen. Until the page sets `camera.moved`, the first minimap moves the
 * camera to the busiest part of the map. A hidden tab draws nothing and so could not keep its
 * socket open, so it closes it and connects again once visible.
 */
export function watch(url: string, canvases: Canvases, camera: WatchCamera, events: Events): () => void {
    const ctx = canvases.map.getContext('2d')!;
    const minimapCtx = canvases.minimap.getContext('2d')!;
    let socket: WebSocket | null = null;
    let stopped = false;
    let retryIn = 1000;
    let retryTimer = 0;
    let previous: Frame | null = null;
    let latest: Frame | null = null;
    let latestAt = 0;
    let minimap: Minimap = { troops: [] };
    let airdrop: Battle['airdrop'] = null;
    // The welcome names the arena; until it comes, the clock's hour does.
    let arena: Arena = arenaFor(Math.floor(Date.now() / 3_600_000) * 3600);
    let sandstorm = false;
    let lastView: { view: View; at: number } | null = null;

    function connect() {
        previous = latest = null;
        lastView = null;
        socket = new WebSocket(url);
        socket.binaryType = 'arraybuffer';
        socket.onmessage = (event) => {
            try {
                receive(event.data);
            } catch {
                // A message this client can't read is skipped; the next one may be fine.
            }
        };
        socket.onclose = (event) => {
            if (stopped || document.hidden) {
                return;
            }
            events.status('reconnecting', event.reason);
            retryTimer = window.setTimeout(connect, retryIn);
            retryIn = Math.min(retryIn * 2, 10_000);
        };
    }

    function receive(data: ArrayBuffer | string) {
        if (data instanceof ArrayBuffer) {
            const message = decodeBinary(data);
            if ('minimap' in message) {
                minimap = message.minimap;
                // Until the viewer looks around, the camera opens on the fighting.
                const fighting = camera.moved ? null : busiest(minimap.troops);
                if (fighting) {
                    Object.assign(camera, fighting, { moved: true });
                }
                return;
            }
            previous = latest;
            latest = message.frame;
            latestAt = performance.now();
            return;
        }
        const message = parseServerMessage(data);
        if (message.type === 'welcome') {
            if (message.protocol !== PROTOCOL_VERSION) {
                stopped = true;
                socket?.close();
                events.status('outdated', '');
                return;
            }
            arena = message.arena;
            retryIn = 1000;
            events.status('watching', '');
            return;
        }
        airdrop = message.airdrop;
        arena = message.arena;
        sandstorm = message.sandstorm ?? false;
        events.battle(message);
    }

    let animation = 0;
    function render(now: number) {
        animation = requestAnimationFrame(render);
        const { width, height } = fit(canvases.map);
        const scale = zoom(width, height);
        const seen = { w: width / scale, h: height / scale };

        // Troops are drawn one frame behind, sliding toward the latest frame.
        const alpha = (now - latestAt) / FRAME_MS;
        const shown = latest && previous ? interpolate(previous, latest, alpha) : (latest?.troops ?? []);
        // A followed troop can be missing until frames for the new view arrive, and after it dies;
        // the camera then stays where it is.
        const followed = camera.follow ? shown.find((troop) => troop.id === camera.follow && troop.hp > 0) : null;
        if (followed) {
            Object.assign(camera, { x: followed.x, y: followed.y });
        }
        Object.assign(camera, clampCamera(camera, seen));

        const view = viewOf(camera, seen);
        if (socket?.readyState === WebSocket.OPEN && viewDue(lastView, view, now)) {
            socket.send(encodeView(view));
            lastView = { view, at: now };
        }

        draw(ctx, canvases.map, {
            troops: shown,
            bullets: previous ? flying(previous.bullets, Math.min(Math.max(alpha, 0), 1)) : [],
            powerUps: latest?.powerUps ?? [],
            arena,
            sandstorm,
            ace: latest?.ace ?? 0,
            veteran: latest?.veteran ?? 0,
            camera,
            now,
        });
        drawMinimap(minimapCtx, canvases.minimap, arena, minimap, view, airdrop, now);
    }

    function onVisibility() {
        window.clearTimeout(retryTimer);
        if (document.hidden) {
            socket?.close();
        } else if (!stopped) {
            retryIn = 1000;
            events.status('connecting', '');
            connect();
        }
    }

    events.status('connecting', '');
    connect();
    animation = requestAnimationFrame(render);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
        stopped = true;
        window.clearTimeout(retryTimer);
        cancelAnimationFrame(animation);
        document.removeEventListener('visibilitychange', onVisibility);
        socket?.close();
    };
}

/** The previous frame's bullets, moved along their path for the part of a frame since. */
function flying(bullets: Bullet[], alpha: number): Bullet[] {
    const travel = (BULLET_SPEED * FRAME_MS * alpha) / 1000;

    return bullets.map((bullet) => ({
        ...bullet,
        x: bullet.x + Math.cos(bullet.angle) * travel,
        y: bullet.y + Math.sin(bullet.angle) * travel,
    }));
}

let minimapBackground: { canvas: HTMLCanvasElement; width: number; arena: Arena } | null = null;

/** The whole map: the field and its obstacles, a dot per troop, the airdrop waiting, and the part
 * on screen. */
function drawMinimap(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    arena: Arena,
    minimap: Minimap,
    view: View,
    airdrop: Battle['airdrop'],
    now: number,
) {
    const { dpr } = fit(canvas);
    const scale = canvas.width / MAP_SIZE.width;
    if (minimapBackground?.width !== canvas.width || minimapBackground.arena !== arena) {
        minimapBackground = {
            canvas: paintMinimapBackground(arena, canvas.width, canvas.height, scale),
            width: canvas.width,
            arena,
        };
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(minimapBackground.canvas, 0, 0);

    const cell = 32 * scale;
    const dot = Math.max(cell, 2 * dpr);
    for (const troop of minimap.troops) {
        ctx.fillStyle = troop.faction === 1 ? COLORS.crustaceanz : COLORS.gopherz;
        ctx.fillRect((troop.x + 0.5) * cell - dot / 2, (troop.y + 0.5) * cell - dot / 2, dot, dot);
    }

    if (airdrop) {
        // A pulsing square, so the crate stands out from the troop dots.
        const size = (6 + Math.sin(now / 200) * 1.5) * dpr;
        ctx.fillStyle = COLORS.airdrop;
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = dpr;
        ctx.fillRect(airdrop.x * scale - size / 2, airdrop.y * scale - size / 2, size, size);
        ctx.strokeRect(airdrop.x * scale - size / 2, airdrop.y * scale - size / 2, size, size);
    }

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeRect(view.x * scale, view.y * scale, view.w * scale, view.h * scale);
}

function paintMinimapBackground(arena: Arena, width: number, height: number, scale: number): HTMLCanvasElement {
    const { map, theme } = arenaLook(arena);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = theme.minimap;
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    for (const zone of map.zones) {
        ctx.fillStyle = zone.kind === 'ice' ? 'rgba(224, 242, 254, 0.8)' : 'rgba(20, 70, 64, 0.85)';
        ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
    }
    for (const [faction, zone] of Object.entries(map.spawns)) {
        ctx.fillStyle = faction === 'gopherz' ? 'rgba(34, 211, 238, 0.35)' : 'rgba(251, 146, 60, 0.35)';
        ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
    }
    ctx.fillStyle = 'rgba(15, 30, 18, 0.75)';
    for (const obstacle of map.obstacles) {
        ctx.beginPath();
        if (obstacle.kind === 'circle') {
            ctx.arc(obstacle.x, obstacle.y, obstacle.r ?? 0, 0, Math.PI * 2);
        } else {
            ctx.rect(obstacle.x, obstacle.y, obstacle.w ?? 0, obstacle.h ?? 0);
        }
        ctx.fill();
    }

    return canvas;
}
