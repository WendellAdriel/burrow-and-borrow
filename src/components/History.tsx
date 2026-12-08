import { useEffect, useState } from 'react';
import { ARENAS, ARENA_NAMES, type Arena } from '../lib/arenas';
import {
    chartSeries,
    fetchBattle,
    fetchBattles,
    linePath,
    type BattleDetail,
    type ArenaRecord,
    type BattlePage,
    type BattleSummary,
    type ChartPoint,
    type Winner,
} from '../lib/history';
import { FACTIONS, type Faction } from '../lib/protocol';
import BattleStats, { NAMES, TEXT } from './BattleStats';

const STROKE: Record<Faction, string> = { gopherz: '#22d3ee', crustaceanz: '#fb923c' };

function hourOf(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        // Battles start on UTC hours, so the time says its zone.
        timeZoneName: 'short',
    });
}

function arenaName(arena: Arena | undefined): string {
    return ARENA_NAMES[arena ?? 'forest'];
}

function winnerText(winner: Winner | null): string {
    return winner === 'gopherz' || winner === 'crustaceanz' ? `${NAMES[winner].side} won` : 'Draw';
}

function Score({ kills }: { kills: Record<Faction, number> }) {
    return (
        <span className="tabular-nums">
            <span className={TEXT.gopherz}>{kills.gopherz}</span>
            <span className="text-slate-500"> – </span>
            <span className={TEXT.crustaceanz}>{kills.crustaceanz}</span>
        </span>
    );
}

/** Finished battles with their winner and score, each linking to its stats. */
export function BattleList({ battles }: { battles: BattleSummary[] }) {
    if (battles.length === 0) {
        return <p className="text-slate-400">No battle has finished yet. A battle ends at the top of every hour.</p>;
    }

    return (
        <ul className="divide-y divide-slate-800 rounded-xl bg-slate-900/60">
            {battles.map((battle) => (
                <li key={battle.id}>
                    <a
                        href={`/history/battle/?id=${battle.id}`}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-slate-800/60"
                    >
                        <span className="text-slate-300">
                            {hourOf(battle.startedAt)}
                            <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300">
                                {arenaName(battle.arena)}
                            </span>
                        </span>
                        <span className="flex items-center gap-4">
                            <Score kills={battle.kills} />
                            <span
                                className={`w-36 text-right font-medium ${
                                    battle.winner === 'gopherz' || battle.winner === 'crustaceanz'
                                        ? TEXT[battle.winner]
                                        : 'text-slate-300'
                                }`}
                            >
                                {winnerText(battle.winner)}
                            </span>
                        </span>
                        {battle.partial && (
                            <span className="w-full text-xs text-amber-300/80">Crustaceanz totals partial</span>
                        )}
                    </a>
                </li>
            ))}
        </ul>
    );
}

/** Go against Rust on every arena: battles won by each side and the draws. */
export function ArenaRecords({ records }: { records: Record<Arena, ArenaRecord> }) {
    return (
        <section aria-labelledby="arena-records">
            <h2 id="arena-records" className="mb-2 text-lg font-semibold">
                Go vs Rust by arena
            </h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {ARENAS.map((arena) => {
                    const r = records[arena];
                    const fought = r.gopherz + r.crustaceanz + r.draws > 0;

                    return (
                        <li key={arena} className="rounded-xl bg-slate-900/60 px-3 py-2 text-sm">
                            <span className="block font-medium text-slate-200">{ARENA_NAMES[arena]}</span>
                            {fought ? (
                                <>
                                    <span className="text-lg font-semibold tabular-nums">
                                        <span className={TEXT.gopherz}>{r.gopherz}</span>
                                        <span className="text-slate-500"> – </span>
                                        <span className={TEXT.crustaceanz}>{r.crustaceanz}</span>
                                    </span>
                                    {r.draws > 0 && (
                                        <span className="block text-xs text-slate-400">
                                            {`${r.draws} draw${r.draws === 1 ? '' : 's'}`}
                                        </span>
                                    )}
                                </>
                            ) : (
                                <span className="block text-xs text-slate-400">not fought yet</span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** The history list, a page of 20 battles at a time. */
export default function History() {
    const [page, setPage] = useState(1);
    const [result, setResult] = useState<BattlePage | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        setResult(null);
        fetchBattles(page)
            .then(setResult)
            .catch(() => setError('The battle history could not be loaded. Try again in a moment.'));
    }, [page]);

    if (error) {
        return <p className="text-red-300">{error}</p>;
    }
    if (!result) {
        return <p className="text-slate-400">Loading battles…</p>;
    }

    return (
        <div className="flex flex-col gap-4">
            {result.arenas && <ArenaRecords records={result.arenas} />}
            <BattleList battles={result.battles} />
            <nav className="flex justify-between text-sm">
                {page > 1 ? (
                    <button type="button" className="underline underline-offset-2" onClick={() => setPage(page - 1)}>
                        Newer battles
                    </button>
                ) : (
                    <span />
                )}
                {result.more && (
                    <button type="button" className="underline underline-offset-2" onClick={() => setPage(page + 1)}>
                        Older battles
                    </button>
                )}
            </nav>
        </div>
    );
}

/** One finished battle, its ID in the page's `?id=`. */
export function BattleView() {
    const [battle, setBattle] = useState<BattleDetail | null | undefined>(undefined);
    const [error, setError] = useState('');

    useEffect(() => {
        const id = Number(new URLSearchParams(window.location.search).get('id'));
        if (!Number.isInteger(id) || id <= 0) {
            setBattle(null);
            return;
        }
        fetchBattle(id)
            .then(setBattle)
            .catch(() => setError('This battle could not be loaded. Try again in a moment.'));
    }, []);

    if (error) {
        return <p className="text-red-300">{error}</p>;
    }
    if (battle === undefined) {
        return <p className="text-slate-400">Loading the battle…</p>;
    }
    if (battle === null) {
        return <p className="text-slate-400">There is no finished battle with that ID.</p>;
    }
    const series = chartSeries(battle.timeline);

    return (
        <div className="flex flex-col gap-6">
            <header>
                <h1 className="text-2xl font-semibold sm:text-3xl">Battle of {hourOf(battle.startedAt)}</h1>
                <p className="mt-1 text-lg">
                    <Score kills={battle.kills} /> · {winnerText(battle.winner)} · {arenaName(battle.arena)}
                </p>
                {battle.partial && (
                    <p className="mt-1 text-sm text-amber-300/80">
                        Crustaceanz's final totals never arrived, so its numbers are the last ones Gopherz heard.
                    </p>
                )}
            </header>

            <section className="grid gap-4 md:grid-cols-3">
                <Chart title="Kills" series={series.kills} unit="" />
                <Chart title="Troops alive" series={series.alive} unit="" />
                <Chart title="Server RAM" series={series.ram} unit=" MB" />
            </section>

            <section className="rounded-xl bg-slate-900/60 p-4 text-sm">
                <BattleStats battle={battle.stats} />
            </section>
        </div>
    );
}

const CHART = { width: 300, height: 140 };

/** A line per side over the battle's 60 minutes, with the highest value marked. */
function Chart({ title, series, unit }: { title: string; series: Record<Faction, ChartPoint[]>; unit: string }) {
    const all = FACTIONS.flatMap((f) => series[f]);
    const maxY = Math.max(0, ...all.map((p) => p.y));
    const box = { ...CHART, maxX: 60, maxY: maxY * 1.1 };

    return (
        <figure className="rounded-xl bg-slate-900/60 p-3">
            <figcaption className="mb-2 flex items-baseline justify-between text-sm">
                <span className="font-medium">{title}</span>
                <span className="flex gap-3 text-xs">
                    {FACTIONS.map((f) => (
                        <span key={f} className={TEXT[f]}>
                            {NAMES[f].stack} {Math.round(series[f].at(-1)?.y ?? 0)}
                            {unit}
                        </span>
                    ))}
                </span>
            </figcaption>
            <svg
                viewBox={`0 0 ${CHART.width} ${CHART.height}`}
                className="h-auto w-full overflow-visible"
                role="img"
                aria-label={`${title} per minute for both sides`}
            >
                {[0.25, 0.5, 0.75].map((f) => (
                    <line
                        key={f}
                        x1="0"
                        x2={CHART.width}
                        y1={CHART.height * f}
                        y2={CHART.height * f}
                        stroke="#1e293b"
                        strokeWidth="1"
                    />
                ))}
                <line x1="0" x2={CHART.width} y1={CHART.height} y2={CHART.height} stroke="#475569" strokeWidth="1" />
                {FACTIONS.map((f) => (
                    <path
                        key={f}
                        d={linePath(series[f], box)}
                        fill="none"
                        stroke={STROKE[f]}
                        strokeWidth="2"
                        strokeLinejoin="round"
                    />
                ))}
            </svg>
            <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                <span>:00</span>
                <span>:30</span>
                <span>:60</span>
            </div>
        </figure>
    );
}
