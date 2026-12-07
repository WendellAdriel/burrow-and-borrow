import { useEffect, useRef, useState } from 'react';
import { isOffensive } from '../lib/names';
import { MAX_HP, type Faction, type FactionScore, type Meter, type ServerMessage } from '../lib/protocol';
import { drawScoreCard, type Score } from '../lib/scorecard';
import { serverFor } from '../lib/servers';
import { newControls, play, type Hud, type Status } from '../lib/session';
import TouchControls from './TouchControls';

type Scores = Extract<ServerMessage, { type: 'scores' }>;
type Meters = Extract<ServerMessage, { type: 'meter' }>;
type Death = Extract<ServerMessage, { type: 'death' }>;
type Welcome = Extract<ServerMessage, { type: 'welcome' }>;

const FACTION_NAMES: Record<Faction, string> = { gopherz: 'Gopherz', crustaceanz: 'Crustaceanz' };
const SPECIALS: Record<Faction, string> = { gopherz: 'Goroutine Burst', crustaceanz: 'Borrow Checker' };
const FACTION_TEXT: Record<Faction, string> = { gopherz: 'text-cyan-300', crustaceanz: 'text-orange-300' };

/** The faction and name from the landing page's form, or null without a usable name. The landing
 * page requires and filters names, and so does this, for links typed by hand. */
function settings(): { faction: Faction; name: string } | null {
    const params = new URLSearchParams(window.location.search);
    const name = (params.get('name') ?? '').trim();
    if (name === '' || isOffensive(name)) {
        return null;
    }

    return { faction: params.get('faction') === 'crustaceanz' ? 'crustaceanz' : 'gopherz', name };
}

export default function Game() {
    const canvas = useRef<HTMLCanvasElement>(null);
    const controls = useRef(newControls());
    const [faction, setFaction] = useState<Faction>('gopherz');
    const [touch, setTouch] = useState(false);
    const [status, setStatus] = useState<{ status: Status; notice: string }>({ status: 'connecting', notice: '' });
    const [hud, setHud] = useState<Hud | null>(null);
    const [scores, setScores] = useState<Scores | null>(null);
    const [meters, setMeters] = useState<Meters | null>(null);
    const [death, setDeath] = useState<Death | null>(null);
    const [share, setShare] = useState<Score | null>(null);
    const session = useRef<{ welcome: Welcome; joinedAt: number; score: number } | null>(null);

    useEffect(() => {
        const picked = settings();
        if (!picked) {
            window.location.replace('/');
            return;
        }
        const { faction, name } = picked;
        const touch = window.matchMedia('(pointer: coarse)').matches;
        setFaction(faction);
        setTouch(touch);

        const stop = play(serverFor(faction).socket, name, canvas.current!, controls.current, touch, {
            status: (status, notice) => setStatus({ status, notice }),
            hud: (hud) => {
                if (session.current) {
                    session.current.score = hud.score;
                }
                setHud(hud);
                if (!hud.respawn) {
                    setDeath(null);
                }
            },
            message: (message) => {
                if (message.type === 'welcome') {
                    session.current = { welcome: message, joinedAt: performance.now(), score: 0 };
                } else if (message.type === 'death') {
                    setDeath(message);
                } else if (message.type === 'scores') {
                    setScores(message);
                } else if (message.type === 'meter') {
                    setMeters(message);
                }
            },
        });

        // A page kept in the back/forward cache would keep its socket, and the server its player.
        const onPageHide = () => stop();
        const onPageShow = (event: PageTransitionEvent) => event.persisted && window.location.reload();
        window.addEventListener('pagehide', onPageHide);
        window.addEventListener('pageshow', onPageShow);

        return () => {
            stop();
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('pageshow', onPageShow);
        };
    }, []);

    const otherSide: Faction = faction === 'gopherz' ? 'crustaceanz' : 'gopherz';

    /** Freezes the session's score as it stood at this death, for the score card. */
    const shareDeath = (death: Death) => {
        const current = session.current;
        if (!current) {
            return;
        }
        setShare({
            name: current.welcome.name,
            id: current.welcome.id,
            faction: current.welcome.faction,
            score: current.score,
            seconds: (performance.now() - current.joinedAt) / 1000,
            killer: death.killer,
            killerFaction: death.killerFaction,
        });
    };

    return (
        <div className="fixed inset-0 overflow-hidden bg-[#0b1020] select-none" style={{ touchAction: 'none' }}>
            <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-label="Arena" />

            {touch && (
                <TouchControls controls={controls.current} special={SPECIALS[faction]} cooldown={hud?.special ?? 0} />
            )}

            <div
                className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-2 p-2 text-xs sm:flex-row sm:justify-between sm:p-3 sm:text-sm"
                style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
                <ScoreBoard scores={scores} />
                <MeterPanel meters={meters} linkUp={hud?.linkUp ?? false} />
            </div>

            {hud && (
                <div
                    className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5 text-sm"
                    style={{ bottom: 'calc(env(safe-area-inset-bottom) + 0.5rem)' }}
                >
                    <div className="flex gap-2">
                        {hud.speedLeft > 0 && (
                            <Badge color="bg-yellow-400" label={`Speed ${Math.ceil(hud.speedLeft)}s`} />
                        )}
                        {hud.rapidLeft > 0 && (
                            <Badge color="bg-pink-400" label={`Rapid ${Math.ceil(hud.rapidLeft)}s`} />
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
                            {SPECIALS[faction]} {hud.special ? `${Math.ceil(hud.special)}s` : 'ready'}
                        </span>
                    </div>
                    {!touch && (
                        <p className="hidden text-xs text-slate-500 sm:block">
                            WASD to move · mouse to aim · click to fire · Space for {SPECIALS[faction]}
                        </p>
                    )}
                </div>
            )}

            {death && hud && hud.respawn > 0 && (
                <Overlay>
                    <p className="text-lg">
                        Taken out by <span className={FACTION_TEXT[death.killerFaction]}>{death.killer}</span>
                    </p>
                    <p className="text-slate-400">Back in {Math.ceil(hud.respawn)}s</p>
                    {!share && (
                        <button
                            type="button"
                            onClick={() => shareDeath(death)}
                            className="pointer-events-auto mt-1 rounded-lg bg-yellow-400 px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-yellow-300"
                        >
                            Share your score
                        </button>
                    )}
                </Overlay>
            )}

            {share && <ShareScore score={share} onClose={() => setShare(null)} />}

            {status.status !== 'playing' && (
                <Overlay>
                    <p className="text-lg">
                        {status.status === 'outdated'
                            ? 'A new version of the game is out.'
                            : status.status === 'connecting'
                              ? `Joining the ${FACTION_NAMES[faction]}…`
                              : 'Reconnecting…'}
                    </p>
                    {status.notice && <p className="text-slate-400">{status.notice}</p>}
                    {status.status === 'outdated' ? (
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

            {hud && !hud.linkUp && status.status === 'playing' && (
                <p className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded bg-slate-900/80 px-3 py-1 text-xs text-amber-300">
                    The {FACTION_NAMES[otherSide]} server is out of reach. You are fighting bots for now.
                </p>
            )}
        </div>
    );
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

/** Shown only where there is room: at least 640 px wide and 560 px tall. */
const ROOMY = 'hidden [@media(min-width:640px)_and_(min-height:560px)]:block';

function ScoreBoard({ scores }: { scores: Scores | null }) {
    if (!scores) {
        return <div />;
    }
    const total = (faction: Faction, score: FactionScore) => (
        <span className={FACTION_TEXT[faction]}>
            {FACTION_NAMES[faction]} {score.score}
        </span>
    );

    return (
        <div className="rounded-lg bg-slate-900/75 px-2.5 py-2 sm:max-w-[48%]">
            <p className="flex flex-wrap gap-x-2 font-semibold whitespace-nowrap tabular-nums">
                {total('gopherz', scores.factions.gopherz)}
                <span className="text-slate-500">vs</span>
                {total('crustaceanz', scores.factions.crustaceanz)}
            </p>
            <ol className={`mt-1 space-y-0.5 ${ROOMY}`}>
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
                    <dd className={ROOMY}>{meter.tasks} tasks</dd>
                    <dd className={ROOMY}>{(meter.bytesPerSecond / 1024).toFixed(0)} KiB/s</dd>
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

/** Previews the score card with buttons to download it or copy it for pasting into a post. It
 * stays open after the respawn until the player closes it. */
function ShareScore({ score, onClose }: { score: Score; onClose: () => void }) {
    const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
    const [status, setStatus] = useState('');
    const canCopy = typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write !== undefined;

    useEffect(() => {
        let url = '';
        let closed = false;
        drawScoreCard(score)
            .then((blob) => {
                // Closed before the card was ready: no URL to make or revoke.
                if (closed) {
                    return;
                }
                url = URL.createObjectURL(blob);
                setCard({ blob, url });
            })
            .catch(() => !closed && setStatus('The score card could not be drawn.'));

        return () => {
            closed = true;
            URL.revokeObjectURL(url);
        };
    }, [score]);

    const copy = () => {
        if (!card) {
            return;
        }
        navigator.clipboard
            .write([new ClipboardItem({ 'image/png': card.blob })])
            .then(() => setStatus('Copied. Paste it into your post.'))
            .catch(() => setStatus('Copying was blocked. Download it instead.'));
    };

    const buttonClass =
        'rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-yellow-400 disabled:opacity-50';

    return (
        <div
            role="dialog"
            aria-label="Share your score"
            onKeyDown={(event) => event.key === 'Escape' && onClose()}
            className="absolute top-1/2 left-1/2 flex w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 rounded-2xl bg-slate-900/95 p-4 shadow-2xl"
        >
            <div className="aspect-[1200/630] w-full overflow-hidden rounded-lg bg-slate-800">
                {card && <img src={card.url} alt={`Score card: ${score.score} points`} className="h-full w-full" />}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
                <a
                    href={card?.url}
                    download="burrow-and-borrow-score.png"
                    aria-disabled={!card}
                    className={`${buttonClass} ${card ? '' : 'pointer-events-none opacity-50'}`}
                >
                    Download
                </a>
                {canCopy && (
                    <button type="button" onClick={copy} disabled={!card} className={buttonClass}>
                        Copy image
                    </button>
                )}
                <button type="button" onClick={onClose} className={buttonClass} autoFocus>
                    Back to the fight
                </button>
            </div>
            {/* Kept mounted, so screen readers announce the text when it changes. */}
            <p role="status" className="text-xs text-slate-400 empty:hidden">
                {status}
            </p>
        </div>
    );
}
