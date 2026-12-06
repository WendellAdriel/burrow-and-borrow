import { useEffect, useRef, useState } from 'react';
import { keyboardInput, stick } from '../lib/controls';
import { interpolate } from '../lib/interpolate';
import {
    PROTOCOL_VERSION,
    decodeFrame,
    encodeInput,
    encodeJoin,
    parseServerMessage,
    type Faction,
    type FactionScore,
    type Frame,
    type Input,
    type Meter,
    type ServerMessage,
} from '../lib/protocol';
import { draw } from '../lib/render';
import { serverFor } from '../lib/servers';

const FRAME_MS = 50;
const POWER_UP_SECONDS = 8;
const LINK_UP = 1;
const SPEED = 8;
const RAPID = 16;
const STICK_RADIUS = 56;
const MAX_HP = 100;

type Status = 'connecting' | 'playing' | 'reconnecting' | 'outdated';
type Scores = Extract<ServerMessage, { type: 'scores' }>;
type Meters = Extract<ServerMessage, { type: 'meter' }>;

interface Hud {
    hp: number;
    score: number;
    special: number;
    respawn: number;
    linkUp: boolean;
    speedLeft: number;
    rapidLeft: number;
}

interface Touch {
    id: number;
    originX: number;
    originY: number;
    dx: number;
    dy: number;
}

const FACTION_NAMES: Record<Faction, string> = { gopherz: 'Gopherz', crustaceanz: 'Crustaceanz' };
const SPECIALS: Record<Faction, string> = { gopherz: 'Goroutine Burst', crustaceanz: 'Borrow Checker' };

function settings(): { faction: Faction; name: string } {
    const params = new URLSearchParams(window.location.search);
    const faction = params.get('faction') === 'crustaceanz' ? 'crustaceanz' : 'gopherz';

    return { faction, name: (params.get('name') ?? '').slice(0, 32) };
}

export default function Game() {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [faction, setFaction] = useState<Faction>('gopherz');
    const [status, setStatus] = useState<Status>('connecting');
    const [notice, setNotice] = useState('');
    const [hud, setHud] = useState<Hud | null>(null);
    const [scores, setScores] = useState<Scores | null>(null);
    const [meters, setMeters] = useState<Meters | null>(null);
    const [death, setDeath] = useState<{ killer: string; killerFaction: Faction } | null>(null);
    const [touchUi, setTouchUi] = useState(false);
    const moveStick = useRef<Touch | null>(null);
    const aimStick = useRef<Touch | null>(null);
    const specialHeld = useRef(false);
    const [, redrawSticks] = useState(0);

    useEffect(() => {
        const { faction, name } = settings();
        setFaction(faction);
        setTouchUi(window.matchMedia('(pointer: coarse)').matches);
        const element = canvas.current;
        const ctx = element?.getContext('2d');
        if (!element || !ctx) {
            return;
        }

        const url = serverFor(faction).socket;
        let socket: WebSocket | null = null;
        let stopped = false;
        let retryIn = 1000;
        let retryTimer = 0;
        let me = 0;
        let previous: Frame | null = null;
        let latest: Frame | null = null;
        let latestAt = 0;
        let lastSent = '';
        let effects = { speedSince: 0, rapidSince: 0 };

        const keys = new Set<string>();
        const mouse = { x: 0, y: 0, down: false };

        function connect() {
            setStatus((current) => (current === 'playing' ? 'reconnecting' : current));
            socket = new WebSocket(url);
            socket.binaryType = 'arraybuffer';
            socket.onopen = () => socket?.send(encodeJoin(name));
            socket.onmessage = (event) => {
                if (event.data instanceof ArrayBuffer) {
                    previous = latest;
                    latest = decodeFrame(event.data);
                    latestAt = performance.now();
                    return;
                }
                const message = parseServerMessage(event.data as string);
                switch (message.type) {
                    case 'welcome':
                        if (message.protocol !== PROTOCOL_VERSION) {
                            stopped = true;
                            setStatus('outdated');
                            socket?.close();
                            return;
                        }
                        me = message.id;
                        retryIn = 1000;
                        lastSent = '';
                        setNotice('');
                        setStatus('playing');
                        break;
                    case 'death':
                        setDeath({ killer: message.killer, killerFaction: message.killerFaction });
                        break;
                    case 'scores':
                        setScores(message);
                        break;
                    case 'meter':
                        setMeters(message);
                        break;
                }
            };
            socket.onclose = (event) => {
                if (stopped) {
                    return;
                }
                // The server explains refusals in the close reason, such as a full arena.
                setNotice(event.reason);
                setStatus('reconnecting');
                retryTimer = window.setTimeout(connect, retryIn);
                retryIn = Math.min(retryIn * 2, 10_000);
            };
        }

        function currentInput(): Input {
            const move = moveStick.current ? stick(moveStick.current.dx, moveStick.current.dy, STICK_RADIUS) : null;
            const aim = aimStick.current ? stick(aimStick.current.dx, aimStick.current.dy, STICK_RADIUS) : null;
            if (move || aim || specialHeld.current) {
                return {
                    fire: (aim?.power ?? 0) > 0,
                    special: specialHeld.current,
                    moveAngle: move?.angle ?? 0,
                    movePower: move?.power ?? 0,
                    aimAngle: aim && aim.power > 0 ? aim.angle : (latest?.players[0]?.angle ?? 0),
                };
            }
            const aimAngle = Math.atan2(mouse.y - element!.clientHeight / 2, mouse.x - element!.clientWidth / 2);

            return keyboardInput(keys, aimAngle, mouse.down, false);
        }

        function sendInput() {
            if (socket?.readyState !== WebSocket.OPEN || !me) {
                return;
            }
            const bytes = encodeInput(currentInput());
            const key = bytes.join(',');
            if (key !== lastSent) {
                socket.send(bytes);
                lastSent = key;
            }
        }

        let animation = 0;
        function frame(now: number) {
            animation = requestAnimationFrame(frame);
            sendInput();
            if (!latest) {
                return;
            }
            const players = previous ? interpolate(previous, latest, (now - latestAt) / FRAME_MS) : latest.players;
            draw(ctx!, element!, { players, bullets: latest.bullets, powerUps: latest.powerUps, me, now });
        }
        animation = requestAnimationFrame(frame);

        // The HUD changes at most ten times a second, so React re-renders that often, not every frame.
        const hudTimer = window.setInterval(() => {
            const self = latest?.players[0];
            if (!latest || !self) {
                return;
            }
            const now = performance.now();
            effects = {
                speedSince: self.flags & SPEED ? effects.speedSince || now : 0,
                rapidSince: self.flags & RAPID ? effects.rapidSince || now : 0,
            };
            const left = (since: number) => (since ? Math.max(POWER_UP_SECONDS - (now - since) / 1000, 0) : 0);
            setHud({
                hp: latest.respawn ? 0 : self.hp,
                score: latest.score,
                special: latest.special / 10,
                respawn: latest.respawn / 10,
                linkUp: (latest.flags & LINK_UP) !== 0,
                speedLeft: left(effects.speedSince),
                rapidLeft: left(effects.rapidSince),
            });
            if (!latest.respawn) {
                setDeath(null);
            }
        }, 100);

        const onKey = (down: boolean) => (event: KeyboardEvent) => {
            if (event.target instanceof HTMLInputElement) {
                return;
            }
            if (down) {
                keys.add(event.code);
            } else {
                keys.delete(event.code);
            }
            if (event.code === 'Space' || event.code.startsWith('Arrow')) {
                event.preventDefault();
            }
        };
        const keyDown = onKey(true);
        const keyUp = onKey(false);
        const onMouseMove = (event: PointerEvent) => {
            if (event.pointerType === 'mouse') {
                const rect = element.getBoundingClientRect();
                mouse.x = event.clientX - rect.left;
                mouse.y = event.clientY - rect.top;
            }
        };
        const onMouseButton = (down: boolean) => (event: PointerEvent) => {
            if (event.pointerType === 'mouse' && event.button === 0) {
                mouse.down = down;
            }
        };
        const mouseDown = onMouseButton(true);
        const mouseUp = onMouseButton(false);
        const onBlur = () => {
            keys.clear();
            mouse.down = false;
        };
        // A page kept in the back/forward cache would keep its socket, and the server its player.
        const onPageHide = () => {
            stopped = true;
            socket?.close();
        };
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) {
                window.location.reload();
            }
        };

        window.addEventListener('keydown', keyDown);
        window.addEventListener('keyup', keyUp);
        window.addEventListener('pointermove', onMouseMove);
        element.addEventListener('pointerdown', mouseDown);
        window.addEventListener('pointerup', mouseUp);
        window.addEventListener('blur', onBlur);
        window.addEventListener('pagehide', onPageHide);
        window.addEventListener('pageshow', onPageShow);
        connect();

        return () => {
            stopped = true;
            socket?.close();
            cancelAnimationFrame(animation);
            window.clearInterval(hudTimer);
            window.clearTimeout(retryTimer);
            window.removeEventListener('keydown', keyDown);
            window.removeEventListener('keyup', keyUp);
            window.removeEventListener('pointermove', onMouseMove);
            element.removeEventListener('pointerdown', mouseDown);
            window.removeEventListener('pointerup', mouseUp);
            window.removeEventListener('blur', onBlur);
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('pageshow', onPageShow);
        };
    }, []);

    // Touch: a stick appears wherever a thumb lands. The left half walks, the right half aims and fires.
    function onTouchStart(event: React.PointerEvent<HTMLDivElement>) {
        if (event.pointerType !== 'touch') {
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const touch = { id: event.pointerId, originX: event.clientX, originY: event.clientY, dx: 0, dy: 0 };
        if (event.clientX < window.innerWidth / 2) {
            moveStick.current ??= touch;
        } else {
            aimStick.current ??= touch;
        }
        redrawSticks((n) => n + 1);
    }

    function onTouchMove(event: React.PointerEvent<HTMLDivElement>) {
        for (const held of [moveStick.current, aimStick.current]) {
            if (held?.id === event.pointerId) {
                held.dx = event.clientX - held.originX;
                held.dy = event.clientY - held.originY;
                redrawSticks((n) => n + 1);
            }
        }
    }

    function onTouchEnd(event: React.PointerEvent<HTMLDivElement>) {
        if (moveStick.current?.id === event.pointerId) {
            moveStick.current = null;
        }
        if (aimStick.current?.id === event.pointerId) {
            aimStick.current = null;
        }
        redrawSticks((n) => n + 1);
    }

    const otherSide: Faction = faction === 'gopherz' ? 'crustaceanz' : 'gopherz';

    return (
        <div className="fixed inset-0 overflow-hidden bg-[#0b1020] select-none" style={{ touchAction: 'none' }}>
            <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-label="Arena" />

            {touchUi && (
                <div
                    className="absolute inset-0"
                    onPointerDown={onTouchStart}
                    onPointerMove={onTouchMove}
                    onPointerUp={onTouchEnd}
                    onPointerCancel={onTouchEnd}
                >
                    {[moveStick.current, aimStick.current].map(
                        (held, index) =>
                            held && (
                                <div
                                    key={index}
                                    className="pointer-events-none absolute rounded-full border-2 border-white/30 bg-white/5"
                                    style={{
                                        left: held.originX - STICK_RADIUS,
                                        top: held.originY - STICK_RADIUS,
                                        width: STICK_RADIUS * 2,
                                        height: STICK_RADIUS * 2,
                                    }}
                                >
                                    <div
                                        className="absolute h-10 w-10 rounded-full bg-white/40"
                                        style={{
                                            left: STICK_RADIUS - 20 + clampStick(held).dx,
                                            top: STICK_RADIUS - 20 + clampStick(held).dy,
                                        }}
                                    />
                                </div>
                            ),
                    )}
                </div>
            )}

            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-2 p-2 text-xs sm:flex-row sm:justify-between sm:p-3 sm:text-sm">
                <ScoreBoard scores={scores} />
                <MeterPanel meters={meters} linkUp={hud?.linkUp ?? false} />
            </div>

            {hud && (
                <div className="pointer-events-none absolute bottom-2 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5 text-sm sm:bottom-4">
                    <div className="flex gap-2">
                        {hud.speedLeft > 0 && (
                            <Badge color="bg-yellow-400" label={`Speed ${hud.speedLeft.toFixed(0)}s`} />
                        )}
                        {hud.rapidLeft > 0 && (
                            <Badge color="bg-pink-400" label={`Rapid ${hud.rapidLeft.toFixed(0)}s`} />
                        )}
                    </div>
                    <div className="flex items-center gap-3 rounded-xl bg-slate-900/80 px-3 py-2 whitespace-nowrap">
                        <div className="h-2.5 w-28 overflow-hidden rounded bg-slate-700 sm:w-40" title="Health">
                            <div
                                className={`h-full ${hud.hp > 40 ? 'bg-green-400' : 'bg-red-400'}`}
                                style={{ width: `${(hud.hp / MAX_HP) * 100}%` }}
                            />
                        </div>
                        <span className="tabular-nums">{hud.score} pts</span>
                        <span className={hud.special ? 'text-slate-400 tabular-nums' : 'text-violet-300'}>
                            {SPECIALS[faction]} {hud.special ? `${hud.special.toFixed(0)}s` : 'ready'}
                        </span>
                    </div>
                    {!touchUi && (
                        <p className="hidden text-xs text-slate-500 sm:block">
                            WASD to move · mouse to aim · click to fire · Space for {SPECIALS[faction]}
                        </p>
                    )}
                </div>
            )}

            {touchUi && hud && (
                <button
                    type="button"
                    className={`absolute right-5 bottom-24 h-16 w-16 rounded-full border-2 text-xs font-semibold ${
                        hud.special
                            ? 'border-slate-600 text-slate-500'
                            : 'border-violet-300 bg-violet-500/30 text-violet-100'
                    }`}
                    onPointerDown={(event) => {
                        event.stopPropagation();
                        specialHeld.current = true;
                    }}
                    onPointerUp={() => (specialHeld.current = false)}
                    onPointerCancel={() => (specialHeld.current = false)}
                    aria-label={SPECIALS[faction]}
                >
                    {hud.special ? hud.special.toFixed(0) : 'Special'}
                </button>
            )}

            {death && hud && hud.respawn > 0 && (
                <Overlay>
                    <p className="text-lg">
                        Taken out by{' '}
                        <span className={death.killerFaction === 'gopherz' ? 'text-cyan-300' : 'text-orange-300'}>
                            {death.killer}
                        </span>
                    </p>
                    <p className="text-slate-400">Back in {Math.ceil(hud.respawn)}s</p>
                </Overlay>
            )}

            {status !== 'playing' && (
                <Overlay>
                    <p className="text-lg">
                        {status === 'outdated'
                            ? 'A new version of the game is out.'
                            : status === 'connecting'
                              ? `Joining the ${FACTION_NAMES[faction]}…`
                              : 'Reconnecting…'}
                    </p>
                    {notice && <p className="text-slate-400">{notice}</p>}
                    {status === 'outdated' ? (
                        <button
                            type="button"
                            className="pointer-events-auto rounded-lg border border-slate-500 px-4 py-1.5"
                            onClick={() => window.location.reload()}
                        >
                            Reload
                        </button>
                    ) : (
                        <a href="/" className="pointer-events-auto text-sm text-slate-400 underline">
                            Back to the factions
                        </a>
                    )}
                </Overlay>
            )}

            {hud && !hud.linkUp && status === 'playing' && (
                <p className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded bg-slate-900/80 px-3 py-1 text-xs text-amber-300">
                    The {FACTION_NAMES[otherSide]} server is out of reach. You are fighting bots for now.
                </p>
            )}
        </div>
    );
}

function clampStick(held: Touch): { dx: number; dy: number } {
    const distance = Math.hypot(held.dx, held.dy);
    const scale = distance > STICK_RADIUS ? STICK_RADIUS / distance : 1;

    return { dx: held.dx * scale, dy: held.dy * scale };
}

function Overlay({ children }: { children: React.ReactNode }) {
    return (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/50 text-center">
            {children}
        </div>
    );
}

function Badge({ color, label }: { color: string; label: string }) {
    return <span className={`rounded px-2 py-0.5 text-xs font-semibold text-slate-900 ${color}`}>{label}</span>;
}

function ScoreBoard({ scores }: { scores: Scores | null }) {
    if (!scores) {
        return <div />;
    }
    const line = (faction: Faction, score: FactionScore) => (
        <span className={faction === 'gopherz' ? 'text-cyan-300' : 'text-orange-300'}>
            {FACTION_NAMES[faction]} {score.score}
        </span>
    );

    return (
        <div className="rounded-lg bg-slate-900/75 px-2.5 py-2 sm:max-w-[48%]">
            <p className="flex flex-wrap gap-x-2 font-semibold whitespace-nowrap tabular-nums">
                {line('gopherz', scores.factions.gopherz)}
                <span className="text-slate-500">vs</span>
                {line('crustaceanz', scores.factions.crustaceanz)}
            </p>
            <ol className="mt-1 hidden space-y-0.5 [@media(min-width:640px)_and_(min-height:560px)]:block">
                {scores.top.map((leader, index) => (
                    <li
                        key={index}
                        className={`flex justify-between gap-4 tabular-nums ${leader.bot ? 'opacity-60' : ''}`}
                    >
                        <span className={leader.faction === 'gopherz' ? 'text-cyan-200' : 'text-orange-200'}>
                            {index + 1}. {leader.name}
                        </span>
                        <span>{leader.score}</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

function MeterPanel({ meters, linkUp }: { meters: Meters | null; linkUp: boolean }) {
    const column = (label: string, meter: Meter | undefined, color: string) => (
        <div className="min-w-0">
            <p className={`font-semibold ${color}`}>{label}</p>
            {meter ? (
                <dl className="whitespace-nowrap text-slate-300 tabular-nums">
                    <dd className="hidden sm:block">{meter.runtime}</dd>
                    <dd>{(meter.rssBytes / 2 ** 20).toFixed(1)} MiB</dd>
                    <dd>{meter.cpuPercent.toFixed(1)}% CPU</dd>
                    <dd>{meter.stepMicros.toFixed(0)} µs step</dd>
                    <dd className="hidden [@media(min-width:640px)_and_(min-height:560px)]:block">
                        {meter.tasks} tasks
                    </dd>
                    <dd className="hidden [@media(min-width:640px)_and_(min-height:560px)]:block">
                        {(meter.bytesPerSecond / 1024).toFixed(0)} KiB/s
                    </dd>
                </dl>
            ) : (
                <p className="text-slate-500">offline</p>
            )}
        </div>
    );

    return (
        <div className="rounded-lg bg-slate-900/75 px-2.5 py-2">
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {column('Go', meters?.gopherz, 'text-cyan-300')}
                {column('Rust', meters?.crustaceanz, 'text-orange-300')}
            </div>
            <p className="mt-1 text-center text-slate-400 tabular-nums">
                {linkUp && meters?.linkRttMillis !== undefined
                    ? `link ${meters.linkRttMillis.toFixed(0)} ms`
                    : 'link down'}
            </p>
        </div>
    );
}
