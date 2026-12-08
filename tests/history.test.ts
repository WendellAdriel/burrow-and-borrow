import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { chartSeries, linePath, type BattleSummary, type Point } from '../src/lib/history';
import { ArenaRecords, BattleList } from '../src/components/History';

function point(minute: number, gopherz: number, crustaceanz: number, rss = [0, 0]): Point {
    return {
        minute,
        kills: { gopherz, crustaceanz },
        alive: { gopherz: 20, crustaceanz: 20 + minute },
        rssBytes: { gopherz: rss[0], crustaceanz: rss[1] },
    };
}

describe('chart series', () => {
    test('turn the timeline into kills, alive and RAM in MB per side', () => {
        const series = chartSeries([
            point(0, 0, 0, [31_457_280, 41_943_040]),
            point(1, 4, 2, [33_554_432, 41_943_040]),
        ]);

        expect(series.kills.gopherz).toEqual([
            { x: 0, y: 0 },
            { x: 1, y: 4 },
        ]);
        expect(series.alive.crustaceanz.map((p) => p.y)).toEqual([20, 21]);
        expect(series.ram.gopherz.map((p) => p.y)).toEqual([30, 32]);
        expect(series.ram.crustaceanz.map((p) => p.y)).toEqual([40, 40]);
    });

    test('draw a line from the first minute to the last across the chart, highest value at the top', () => {
        const path = linePath(
            [
                { x: 0, y: 0 },
                { x: 30, y: 5 },
                { x: 60, y: 10 },
            ],
            { width: 600, height: 100, maxX: 60, maxY: 10 },
        );

        expect(path).toBe('M0,100 L300,50 L600,0');
    });

    test('a battle with nothing to chart draws flat at the bottom', () => {
        expect(linePath([{ x: 0, y: 0 }], { width: 600, height: 100, maxX: 0, maxY: 0 })).toBe('M0,100');
    });
});

describe('battle list', () => {
    const battles: BattleSummary[] = [
        {
            id: 1_796_662_800,
            arena: 'swamp',
            startedAt: '2026-12-07T17:00:00Z',
            endedAt: '2026-12-07T18:00:00Z',
            winner: 'crustaceanz',
            kills: { gopherz: 212, crustaceanz: 287 },
            partial: false,
        },
        {
            id: 1_796_659_200,
            arena: 'snow',
            startedAt: '2026-12-07T16:00:00Z',
            endedAt: '2026-12-07T17:00:00Z',
            winner: 'draw',
            kills: { gopherz: 40, crustaceanz: 40 },
            partial: true,
        },
    ];

    test('shows each battle with its winner and score, linking to its stats', () => {
        const html = renderToString(createElement(BattleList, { battles }));

        expect(html).toContain('Crustaceanz won');
        expect(html).toMatch(/212.*287/s);
        expect(html).toContain('Draw');
        expect(html).toContain('href="/history/battle/?id=1796662800"');
        expect(html).toContain('Crustaceanz totals partial');
        expect(html).toMatch(/Swamp.*Snow/s);
    });

    test('a battle saved before arenas rotated was fought in the forest', () => {
        const old = { ...battles[0], arena: undefined } as unknown as BattleSummary;

        expect(renderToString(createElement(BattleList, { battles: [old] }))).toContain('Forest');
    });

    test('shows Go against Rust on every arena, with the draws', () => {
        const html = renderToString(
            createElement(ArenaRecords, {
                records: {
                    forest: { gopherz: 3, crustaceanz: 1, draws: 0 },
                    desert: { gopherz: 0, crustaceanz: 2, draws: 1 },
                    snow: { gopherz: 0, crustaceanz: 0, draws: 0 },
                    swamp: { gopherz: 1, crustaceanz: 1, draws: 0 },
                    ruins: { gopherz: 0, crustaceanz: 0, draws: 0 },
                },
            }),
        );

        expect(html).toMatch(/Forest.*3.*1/s);
        expect(html).toMatch(/Desert.*0.*2.*1 draw/s);
        expect(html).toMatch(/Ruins.*not fought yet/s);
    });

    test('says when no battle has finished yet', () => {
        expect(renderToString(createElement(BattleList, { battles: [] }))).toContain('No battle has finished yet');
    });
});
