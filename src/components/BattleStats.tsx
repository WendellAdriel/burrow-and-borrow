import { MASCOTS } from '../lib/classes';
import { CLASSES, FACTIONS, type Battle, type Faction, type Totals } from '../lib/protocol';

export const NAMES: Record<Faction, { side: string; one: string; stack: string; effect: string }> = {
    gopherz: { side: 'Gopherz', one: 'Gopher', stack: 'Go', effect: 'Burst kills' },
    crustaceanz: { side: 'Crustaceanz', one: 'Crustacean', stack: 'Rust', effect: 'Shield blocks' },
};
export const TEXT: Record<Faction, string> = { gopherz: 'text-cyan-300', crustaceanz: 'text-orange-300' };

type Row<T> = [string, (value: T, faction: Faction) => string];

const TOTALS: Row<Totals>[] = [
    ['Alive', (t) => `${t.alive}`],
    ['Peak alive', (t) => `${t.peakAlive}`],
    ['Fielded', (t) => `${t.fielded}`],
    ['Added by viewers', (t) => `${t.reinforcements}`],
    ['Kills', (t) => `${t.kills}`],
    ['Deaths', (t) => `${t.deaths}`],
    ['K/D', (t) => (t.deaths ? (t.kills / t.deaths).toFixed(2) : `${t.kills}`)],
    ['Accuracy', (t) => (t.shots ? `${Math.round((t.hits / t.shots) * 100)}%` : '–')],
    ['Avg lifespan', (t) => `${Math.round(t.averageLifespanSeconds)} s`],
    ['Specials used', (t) => `${t.specials}`],
    // Each special does something else, so each side's effect gets its own row.
    ...FACTIONS.map((own): Row<Totals> => [NAMES[own].effect, (t, f) => (f === own ? `${t.specialEffect}` : '–')]),
    ['Power-ups', (t) => `${t.powerUps}`],
];

/** Right now, while the battle runs. */
const LIVE: Row<Battle>[] = [
    ['RAM', (b, f) => mb(b.meters[f]?.rssBytes)],
    ['CPU', (b, f) => percent(b.meters[f]?.cpuPercent)],
    ['Step', (b, f) => micros(b.meters[f]?.stepMicros)],
    ['Tasks', (b, f) => `${b.meters[f]?.tasks ?? '–'}`],
    ['Out', (b, f) => kb(b.meters[f]?.bytesPerSecond)],
    ['Peak RAM', (b, f) => mb(b.runtime[f]?.peakRssBytes)],
    ['Peak step', (b, f) => micros(b.runtime[f]?.peakStepMicros)],
];

/** Over the whole battle, as it was saved. */
const SAVED: Row<Battle>[] = [
    ['Runtime', (b, f) => b.runtime[f]?.runtime || '–'],
    ['Peak RAM', (b, f) => mb(b.runtime[f]?.peakRssBytes)],
    ['Avg CPU', (b, f) => percent(b.runtime[f]?.averageCpuPercent)],
    ['Peak CPU', (b, f) => percent(b.runtime[f]?.peakCpuPercent)],
    ['Avg step', (b, f) => micros(b.runtime[f]?.averageStepMicros)],
    ['Peak step', (b, f) => micros(b.runtime[f]?.peakStepMicros)],
    ['Peak tasks', (b, f) => `${b.runtime[f]?.peakTasks ?? '–'}`],
    ['Peak troops', (b, f) => `${b.runtime[f]?.peakTroops ?? '–'}`],
    ['RAM / 100 troops', (b, f) => perHundred(b, f, 'peakRssBytes', (v) => mb(v))],
    ['CPU / 100 troops', (b, f) => perHundred(b, f, 'peakCpuPercent', (v) => percent(v))],
];

/** A battle's totals, heroes, and both servers' numbers, live or as saved. */
export default function BattleStats({ battle, live = false }: { battle: Battle; live?: boolean }) {
    const none = live ? 'none yet' : 'none';
    // Battles saved before classes have no per-class totals.
    const gopherz = battle.factions.gopherz?.classes;
    const crustaceanz = battle.factions.crustaceanz?.classes;
    const byClass = gopherz && crustaceanz ? { gopherz, crustaceanz } : null;
    const link = live
        ? `${battle.viewers} watching · link ${battle.linkRttMillis !== undefined ? `${battle.linkRttMillis.toFixed(1)} ms` : 'down'}`
        : `Average link round trip ${battle.averageLinkRttMillis ? `${battle.averageLinkRttMillis.toFixed(1)} ms` : '–'}`;

    return (
        <>
            <Table
                head={['', ...FACTIONS.map((f) => NAMES[f].side)]}
                rows={TOTALS.map(([label, value]) => [label, ...FACTIONS.map((f) => value(battle.factions[f], f))])}
            />

            <h3 className="mt-3 mb-1 font-semibold">Heroes</h3>
            <p>
                <span className="text-amber-300">★ Ace</span>{' '}
                {battle.ace ? (
                    <>
                        <span className={TEXT[battle.ace.faction]}>{battle.ace.tag}</span>, {battle.ace.kills} kills
                    </>
                ) : (
                    none
                )}
            </p>
            <p>
                <span className="text-slate-300">🎖 Veteran</span>{' '}
                {battle.veteran ? (
                    <>
                        <span className={TEXT[battle.veteran.faction]}>{battle.veteran.tag}</span>,{' '}
                        {Math.round(battle.veteran.seconds)} s alive
                    </>
                ) : (
                    none
                )}
            </p>
            {battle.classAces &&
                CLASSES.map((troopClass) => {
                    const ace = battle.classAces?.[troopClass];

                    return (
                        ace && (
                            <p key={troopClass} className="text-slate-300">
                                <span className="text-amber-300">★</span>{' '}
                                <span className="capitalize">{troopClass}</span> Ace{' '}
                                <span className={TEXT[ace.faction]}>{ace.tag}</span>, {ace.kills} kills
                            </p>
                        )
                    );
                })}
            <p className="mt-1 text-slate-400">
                {battle.leadChanges} lead changes
                {battle.biggestLead &&
                    `, biggest lead ${battle.biggestLead.kills} by ${NAMES[battle.biggestLead.faction].side}`}
            </p>

            {byClass && (
                <>
                    <h3 className="mt-3 mb-1 font-semibold">By class</h3>
                    <Table
                        head={['Kills / deaths (fielded)', ...FACTIONS.map((f) => NAMES[f].stack)]}
                        rows={CLASSES.map((troopClass) => [
                            FACTIONS.map((f) => MASCOTS[f][troopClass]).join(' · '),
                            ...FACTIONS.map((f) => {
                                const c = byClass[f][troopClass];

                                return `${c.kills} / ${c.deaths} (${c.fielded})`;
                            }),
                        ])}
                    />
                </>
            )}

            <h3 className="mt-3 mb-1 font-semibold">Go vs Rust</h3>
            <Table
                head={['', ...FACTIONS.map((f) => NAMES[f].stack)]}
                rows={(live ? LIVE : SAVED).map(([label, value]) => [label, ...FACTIONS.map((f) => value(battle, f))])}
            />
            <p className="mt-1 text-slate-400">{link}</p>
        </>
    );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
    return (
        <table className="w-full tabular-nums">
            <thead>
                <tr className="text-slate-400">
                    {head.map((cell, i) => (
                        <th key={i} className={`font-normal ${i ? 'pl-3 text-right' : 'text-left'}`}>
                            {cell}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {rows.map(([label, ...cells]) => (
                    <tr key={label} className="border-t border-slate-800">
                        <td className="py-0.5 text-slate-300">{label}</td>
                        {cells.map((cell, i) => (
                            <td key={i} className="py-0.5 pl-3 text-right">
                                {cell}
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** What a server needed at its peak for every 100 troops it ran. */
function perHundred(
    battle: Battle,
    faction: Faction,
    peak: 'peakRssBytes' | 'peakCpuPercent',
    format: (value: number) => string,
): string {
    const runtime = battle.runtime[faction];

    return runtime?.peakTroops ? format((runtime[peak] / runtime.peakTroops) * 100) : '–';
}

const mb = (bytes?: number) => (bytes === undefined ? '–' : `${(bytes / 1048576).toFixed(1)} MB`);
const kb = (bytes?: number) => (bytes === undefined ? '–' : `${Math.round(bytes / 1024)} KB/s`);
const percent = (value?: number) => (value === undefined ? '–' : `${value.toFixed(1)}%`);
const micros = (value?: number) => (value === undefined ? '–' : `${Math.round(value)} µs`);
