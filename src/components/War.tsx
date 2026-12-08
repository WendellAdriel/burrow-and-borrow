import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ARENA_NAMES, MAP_SIZE as map } from '../lib/arenas';
import { clampCamera, fromMinimap, pan, type Camera } from '../lib/camera';
import { CLASS_INFO, MASCOTS } from '../lib/classes';
import { CLASSES, FACTIONS, type Battle, type Faction, type TroopClass } from '../lib/protocol';
import { addTroop, type AddedTroop, type AddResult } from '../lib/reinforce';
import { zoom } from '../lib/render';
import { serverFor } from '../lib/servers';
import { watch, type Status, type WatchCamera } from '../lib/session';
import BattleStats, { NAMES, TEXT } from './BattleStats';

const BUTTON: Record<Faction, string> = {
    gopherz: 'bg-cyan-500 hover:bg-cyan-400 text-slate-950',
    crustaceanz: 'bg-orange-500 hover:bg-orange-400 text-slate-950',
};
/** How far one arrow key press pans, in world units. */
const KEY_STEP = 200;

/** What the latest add of a faction answered, and the class it was for. */
type Notice = (AddResult | { kind: 'busy' }) & { troopClass: TroopClass };

export default function War() {
    const canvas = useRef<HTMLCanvasElement>(null);
    const minimap = useRef<HTMLCanvasElement>(null);
    const camera = useRef<WatchCamera>({ x: map.width / 2, y: map.height / 2 });
    const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);
    const [server, setServer] = useState<Faction | null>(null);
    const [status, setStatus] = useState<{ status: Status; notice: string }>({ status: 'connecting', notice: '' });
    const [battle, setBattle] = useState<Battle | null>(null);
    const [notices, setNotices] = useState<Partial<Record<Faction, Notice>>>({});
    const [chosen, setChosen] = useState<Record<Faction, TroopClass>>({ gopherz: 'grunt', crustaceanz: 'grunt' });
    const [statsOpen, setStatsOpen] = useState(false);

    useEffect(() => {
        // Each visit watches through either server, so viewers split the load between them.
        setServer(Math.random() < 0.5 ? 'gopherz' : 'crustaceanz');
        setStatsOpen(window.matchMedia('(min-width: 1024px)').matches);
    }, []);

    useEffect(() => {
        if (!server) {
            return;
        }
        setBattle(null);
        const stop = watch(
            serverFor(server).socket,
            { map: canvas.current!, minimap: minimap.current! },
            camera.current,
            { status: (status, notice) => setStatus({ status, notice }), battle: setBattle },
        );
        // A page kept in the back/forward cache would keep its socket open.
        const onPageHide = () => stop();
        const onPageShow = (event: PageTransitionEvent) => event.persisted && window.location.reload();
        window.addEventListener('pagehide', onPageHide);
        window.addEventListener('pageshow', onPageShow);

        return () => {
            stop();
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('pageshow', onPageShow);
        };
    }, [server]);

    const seen = () => {
        const { clientWidth: w, clientHeight: h } = canvas.current!;
        const scale = zoom(w, h);

        return { scale, size: { w: w / scale, h: h / scale } };
    };

    const moveTo = (point: Camera) => {
        Object.assign(camera.current, clampCamera(point, seen().size), { moved: true, follow: undefined });
    };

    /** Moves to a troop and keeps it in the middle while it is in sight. */
    const follow = (id: number, point: Camera) => {
        moveTo(point);
        camera.current.follow = id;
    };

    // One pointer drags at a time, so a second finger can't make the map jump.
    const onMapDown = (event: PointerEvent<HTMLCanvasElement>) => {
        if (drag.current) {
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onMapMove = (event: PointerEvent<HTMLCanvasElement>) => {
        if (drag.current?.pointer !== event.pointerId) {
            return;
        }
        const { scale, size } = seen();
        const delta = { dx: event.clientX - drag.current.x, dy: event.clientY - drag.current.y };
        Object.assign(camera.current, pan(camera.current, delta, scale, size), { moved: true, follow: undefined });
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onMapUp = (event: PointerEvent<HTMLCanvasElement>) => {
        if (drag.current?.pointer === event.pointerId) {
            drag.current = null;
        }
    };
    const onMapKey = (event: KeyboardEvent<HTMLCanvasElement>) => {
        const step: Record<string, [number, number]> = {
            ArrowLeft: [-KEY_STEP, 0],
            ArrowRight: [KEY_STEP, 0],
            ArrowUp: [0, -KEY_STEP],
            ArrowDown: [0, KEY_STEP],
        };
        const [dx, dy] = step[event.key] ?? [0, 0];
        if (dx || dy) {
            event.preventDefault();
            moveTo({ x: camera.current.x + dx, y: camera.current.y + dy });
        }
    };

    const onMinimap = (event: PointerEvent<HTMLCanvasElement>) => {
        if (event.type === 'pointerdown') {
            event.currentTarget.setPointerCapture(event.pointerId);
        } else if (event.buttons === 0) {
            return;
        }
        const box = event.currentTarget.getBoundingClientRect();
        moveTo(
            fromMinimap({ x: event.clientX - box.left, y: event.clientY - box.top }, { w: box.width, h: box.height }),
        );
    };

    const add = async (faction: Faction) => {
        const troopClass = chosen[faction];
        setNotices((notices) => ({ ...notices, [faction]: { kind: 'busy', troopClass } }));
        const result: Notice = { ...(await addTroop(serverFor(faction).troops, troopClass)), troopClass };
        setNotices((notices) => ({ ...notices, [faction]: result }));
        const clearIn = result.kind === 'wait' ? result.millis : result.kind === 'added' ? 8000 : 4000;
        window.setTimeout(
            () =>
                setNotices((notices) => (notices[faction] === result ? { ...notices, [faction]: undefined } : notices)),
            clearIn,
        );
    };

    return (
        <div className="fixed inset-0 overflow-hidden bg-[#0b1020] select-none" style={{ touchAction: 'none' }}>
            <canvas
                ref={canvas}
                className="absolute inset-0 h-full w-full cursor-grab outline-none active:cursor-grabbing"
                aria-label="The battlefield. Drag or use the arrow keys to look around."
                tabIndex={0}
                onPointerDown={onMapDown}
                onPointerMove={onMapMove}
                onPointerUp={onMapUp}
                onPointerCancel={onMapUp}
                onKeyDown={onMapKey}
            />

            <header
                className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-1 p-2 sm:p-3"
                style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
                <h1 className="sr-only">Burrow &amp; Borrow: Total War</h1>
                <Scoreboard battle={battle} />
                <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
                    <Connection status={status} server={server} battle={battle} onSwitch={setServer} />
                    <button
                        type="button"
                        className="rounded-lg bg-slate-900/85 px-2.5 py-1 text-xs font-medium text-slate-100 shadow hover:bg-slate-800"
                        aria-expanded={statsOpen}
                        onClick={() => setStatsOpen((open) => !open)}
                    >
                        {statsOpen ? 'Hide stats' : 'Stats'}
                    </button>
                    <a
                        href="/history/"
                        className="rounded-lg bg-slate-900/85 px-2.5 py-1 text-xs font-medium text-slate-100 shadow hover:bg-slate-800"
                    >
                        History
                    </a>
                </div>
            </header>

            <div
                className="absolute left-2 flex flex-col items-start gap-2 sm:left-3"
                style={{ bottom: 'calc(env(safe-area-inset-bottom) + 0.5rem)' }}
            >
                <canvas
                    ref={minimap}
                    className="h-[75px] w-[120px] cursor-pointer rounded-lg border border-slate-500/70 shadow-lg roomy:h-[150px] roomy:w-[240px]"
                    aria-label="Minimap. Tap a spot to look there."
                    onPointerDown={onMinimap}
                    onPointerMove={onMinimap}
                />
            </div>

            <div
                className="absolute right-2 flex max-w-[calc(100vw-9rem)] flex-col items-end gap-2 sm:right-3 roomy:max-w-[calc(100vw-17rem)]"
                style={{ bottom: 'calc(env(safe-area-inset-bottom) + 0.5rem)' }}
            >
                {FACTIONS.map((faction) => (
                    <AddButton
                        key={faction}
                        faction={faction}
                        chosen={chosen[faction]}
                        onChoose={(troopClass) => setChosen((chosen) => ({ ...chosen, [faction]: troopClass }))}
                        notice={notices[faction]}
                        onAdd={() => add(faction)}
                        onShow={(troop) => follow(troop.id, troop)}
                    />
                ))}
            </div>

            {statsOpen && battle && <StatsPanel battle={battle} onClose={() => setStatsOpen(false)} />}
        </div>
    );
}

function Scoreboard({ battle }: { battle: Battle | null }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);

        return () => window.clearInterval(timer);
    }, []);
    const left = battle ? Math.max(0, Math.round((Date.parse(battle.endsAt) - now) / 1000)) : 0;

    return (
        <div className="flex items-center gap-3 rounded-xl bg-slate-900/85 px-3 py-1.5 shadow-lg sm:gap-4 sm:px-4 sm:py-2">
            {FACTIONS.map((faction, i) => (
                <div key={faction} className={`flex items-baseline gap-2 ${i === 1 ? 'order-4' : ''}`}>
                    <span className={`text-sm font-semibold sm:text-base ${TEXT[faction]}`}>{NAMES[faction].side}</span>
                    <span className="text-xl font-bold tabular-nums sm:text-2xl">
                        {battle?.factions[faction]?.kills ?? '–'}
                    </span>
                    <span className="hidden text-xs text-slate-400 tabular-nums sm:inline">
                        {battle ? `${battle.factions[faction]?.alive ?? 0} alive` : ''}
                    </span>
                </div>
            ))}
            <div className="order-2 flex flex-col items-center text-xs leading-tight text-slate-300 sm:text-sm">
                <span className="tabular-nums" title="Time left">
                    {battle ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '--:--'}
                </span>
                {battle && (
                    <span className="text-[10px] tracking-wide text-slate-400 uppercase sm:text-[11px]">
                        {ARENA_NAMES[battle.arena]}
                        {battle.sandstorm ? ' · sandstorm' : ''}
                    </span>
                )}
            </div>
        </div>
    );
}

function Connection({
    status,
    server,
    battle,
    onSwitch,
}: {
    status: { status: Status; notice: string };
    server: Faction | null;
    battle: Battle | null;
    onSwitch: (faction: Faction) => void;
}) {
    if (!server) {
        return null;
    }
    const other: Faction = server === 'gopherz' ? 'crustaceanz' : 'gopherz';
    const text: Record<Status, string> = {
        connecting: 'Connecting',
        watching: `Watching via ${NAMES[server].side} (${NAMES[server].stack})`,
        reconnecting: `Reconnecting${status.notice ? `: ${status.notice}` : ''}`,
        outdated: 'A new version is out. Reload the page.',
    };

    return (
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg bg-slate-900/75 px-2.5 py-1 text-xs text-slate-300">
            <span>{text[status.status]}</span>
            {battle && !battle.linkUp && <span className="text-amber-300">· {NAMES[other].side} out of sight</span>}
            <button
                type="button"
                className="font-medium text-slate-100 underline decoration-slate-500 underline-offset-2 hover:decoration-slate-200"
                onClick={() => onSwitch(other)}
            >
                Switch to {NAMES[other].stack}
            </button>
        </div>
    );
}

function AddButton({
    faction,
    chosen,
    onChoose,
    notice,
    onAdd,
    onShow,
}: {
    faction: Faction;
    chosen: TroopClass;
    onChoose: (troopClass: TroopClass) => void;
    notice: Notice | undefined;
    onAdd: () => void;
    onShow: (troop: AddedTroop) => void;
}) {
    // Each class waits on its own, so a wait only holds the button for the class it was for.
    const waiting = notice?.troopClass === chosen && (notice.kind === 'busy' || notice.kind === 'wait');

    return (
        <div className="flex flex-col items-end gap-1">
            <fieldset className="flex flex-wrap justify-end gap-1 rounded-lg bg-slate-900/80 p-1 shadow">
                <legend className="sr-only">{NAMES[faction].one} class</legend>
                {CLASSES.map((troopClass) => (
                    <label
                        key={troopClass}
                        title={`${MASCOTS[faction][troopClass]}: ${CLASS_INFO[troopClass].role}.`}
                        className={`cursor-pointer rounded-md px-1.5 py-0.5 text-center text-[11px] leading-tight font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white sm:px-2 sm:text-xs ${
                            troopClass === chosen ? BUTTON[faction] : 'text-slate-300 hover:bg-slate-700/80'
                        }`}
                    >
                        <input
                            type="radio"
                            className="sr-only"
                            name={`class-${faction}`}
                            value={troopClass}
                            checked={troopClass === chosen}
                            onChange={() => onChoose(troopClass)}
                        />
                        <span className="capitalize">{troopClass}</span>
                        <span className="sr-only">
                            , {MASCOTS[faction][troopClass]}, {CLASS_INFO[troopClass].role}, one every
                        </span>
                        <span className="block text-[10px] opacity-70 tabular-nums">
                            {CLASS_INFO[troopClass].waitSeconds} s
                        </span>
                    </label>
                ))}
            </fieldset>
            <div className="flex items-center gap-2">
                {notice && <NoticeText faction={faction} notice={notice} onShow={onShow} />}
                <button
                    type="button"
                    className={`rounded-xl px-4 py-2.5 text-sm font-semibold shadow-lg transition disabled:cursor-not-allowed disabled:opacity-60 sm:text-base ${BUTTON[faction]}`}
                    disabled={waiting}
                    onClick={onAdd}
                >
                    + {MASCOTS[faction][chosen]}
                </button>
            </div>
        </div>
    );
}

function NoticeText({
    faction,
    notice,
    onShow,
}: {
    faction: Faction;
    notice: Notice;
    onShow: (troop: AddedTroop) => void;
}) {
    const box = 'rounded-lg bg-slate-900/85 px-2.5 py-1.5 text-xs text-slate-200 shadow sm:text-sm';
    switch (notice.kind) {
        case 'busy':
            return null;
        case 'added':
            return (
                <div className={box}>
                    <span className={TEXT[faction]}>{notice.troop.tag}</span> joined.{' '}
                    <button
                        type="button"
                        className="font-medium underline underline-offset-2"
                        onClick={() => onShow(notice.troop)}
                    >
                        Show me
                    </button>
                </div>
            );
        case 'wait':
            return (
                <div className={box}>
                    Next {MASCOTS[faction][notice.troopClass]} in {Math.max(1, Math.ceil(notice.millis / 1000))} s
                </div>
            );
        case 'full':
            return (
                <div className={box}>
                    {/* A 409 for a heavy means the side or its heavies are full, and the body doesn't say which. */}
                    No room for another {MASCOTS[faction][notice.troopClass]} right now
                </div>
            );
        case 'error':
            return <div className={`${box} text-red-300`}>{notice.message}</div>;
    }
}

function StatsPanel({ battle, onClose }: { battle: Battle; onClose: () => void }) {
    return (
        <aside
            className="absolute inset-x-2 top-28 bottom-52 overflow-y-auto rounded-xl bg-slate-900/90 p-3 text-xs shadow-xl sm:inset-x-auto sm:top-24 sm:right-3 sm:bottom-auto sm:max-h-[calc(100%-19rem)] sm:w-80 sm:text-sm lg:top-3 lg:max-h-[calc(100%-13.5rem)]"
            aria-label="Battle statistics"
        >
            <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">This battle</h2>
                <button type="button" className="text-slate-400 hover:text-slate-100" onClick={onClose}>
                    Close
                </button>
            </div>
            <BattleStats battle={battle} live />
        </aside>
    );
}
