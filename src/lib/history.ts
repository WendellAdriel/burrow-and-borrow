import type { Arena } from './arenas';
import { FACTIONS, type Battle, type Faction } from './protocol';
import { serverFor } from './servers';

export type Winner = Faction | 'draw';

export interface BattleSummary {
    id: number;
    /** Missing on battles saved before arenas rotated, which were all fought in the forest. */
    arena?: Arena;
    startedAt: string;
    endedAt: string | null;
    winner: Winner | null;
    kills: Record<Faction, number>;
    /** Crustaceanz's final totals never came, so they are the last heard. */
    partial: boolean;
}

/** One minute of a saved battle. */
export interface Point {
    minute: number;
    kills: Record<Faction, number>;
    alive: Record<Faction, number>;
    rssBytes: Record<Faction, number>;
}

export interface BattleDetail extends BattleSummary {
    stats: Battle;
    timeline: Point[];
}

/** How many battles each side won, and how many were drawn, on one arena. */
export interface ArenaRecord {
    gopherz: number;
    crustaceanz: number;
    draws: number;
}

export interface BattlePage {
    battles: BattleSummary[];
    /** Missing from a server that predates arenas. */
    arenas?: Record<Arena, ArenaRecord>;
    page: number;
    more: boolean;
}

/** Finished battles, newest first, from Gopherz, which saves them. */
export async function fetchBattles(page: number): Promise<BattlePage> {
    return get(`${serverFor('gopherz').battles}?page=${page}`);
}

/** One finished battle, or null when Gopherz has no battle with that ID. */
export async function fetchBattle(id: number): Promise<BattleDetail | null> {
    try {
        return await get(`${serverFor('gopherz').battles}/${id}`);
    } catch (error) {
        if (error instanceof NotFound) {
            return null;
        }
        throw error;
    }
}

class NotFound extends Error {}

async function get<T>(url: string): Promise<T> {
    const response = await fetch(url);
    if (response.status === 404) {
        throw new NotFound(url);
    }
    if (!response.ok) {
        throw new Error(`Gopherz answered ${response.status}.`);
    }

    return (await response.json()) as T;
}

export interface ChartPoint {
    x: number;
    y: number;
}

type Series = Record<Faction, ChartPoint[]>;

/** The timeline as one line per side for kills, troops alive, and each server's RAM in MB. */
export function chartSeries(timeline: Point[]): { kills: Series; alive: Series; ram: Series } {
    const series = (value: (point: Point, faction: Faction) => number): Series =>
        Object.fromEntries(
            FACTIONS.map((faction) => [faction, timeline.map((p) => ({ x: p.minute, y: value(p, faction) }))]),
        ) as Series;

    return {
        kills: series((p, f) => p.kills[f]),
        alive: series((p, f) => p.alive[f]),
        ram: series((p, f) => p.rssBytes[f] / 1_048_576),
    };
}

/** An SVG path for the points in a box of `width` by `height`, with 0 at the bottom. */
export function linePath(
    points: ChartPoint[],
    box: { width: number; height: number; maxX: number; maxY: number },
): string {
    const x = (value: number) => round(box.maxX ? (value / box.maxX) * box.width : 0);
    const y = (value: number) => round(box.maxY ? box.height - (value / box.maxY) * box.height : box.height);

    return points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x)},${y(p.y)}`).join(' ');
}

function round(value: number): number {
    return Math.round(value * 10) / 10;
}
