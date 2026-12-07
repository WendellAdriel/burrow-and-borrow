import { describe, expect, test } from 'vitest';
import tagVectors from '../protocol/vectors/tags.json';
import { interpolate } from '../src/lib/interpolate';
import { tagOf, type Frame, type Troop } from '../src/lib/protocol';
import { serverFor } from '../src/lib/servers';
import { COATS, coatOf, shiftHue } from '../src/lib/sprites';

function troop(id: number, x: number, y: number, angle = 0): Troop {
    return { id, x, y, angle, hp: 100, flags: 0, adjective: 0, noun: 0, class: 0 };
}

function frame(troops: Troop[]): Frame {
    return { tick: 1, flags: 0, ace: 0, veteran: 0, troops, bullets: [], powerUps: [] };
}

describe('interpolate', () => {
    test('moves troops part of the way from the previous frame to the next', () => {
        const troops = interpolate(frame([troop(1, 100, 200)]), frame([troop(1, 200, 100)]), 0.25);

        expect(troops[0]).toMatchObject({ id: 1, x: 125, y: 175 });
    });

    test('turns the short way across the back of the circle', () => {
        const [turned] = interpolate(frame([troop(1, 0, 0, 3)]), frame([troop(1, 0, 0, -3)]), 0.5);

        expect(Math.abs(turned.angle)).toBeCloseTo(Math.PI, 5);
    });

    test('does not slide a troop that jumped across the map', () => {
        const [jumped] = interpolate(frame([troop(2, 0, 0)]), frame([troop(2, 600, 0)]), 0.5);

        expect(jumped.x).toBe(600);
    });

    test('shows a troop new in the next frame where it is, and stops at the next frame', () => {
        const troops = interpolate(frame([]), frame([troop(2, 300, 400)]), 0.5);
        const overshoot = interpolate(frame([troop(1, 0, 0)]), frame([troop(1, 100, 0)]), 3);

        expect(troops[0]).toMatchObject({ id: 2, x: 300, y: 400 });
        expect(overshoot[0].x).toBe(100);
    });
});

describe('tags', () => {
    test.each(tagVectors.cases)('$faction $adjective $noun reads $tag', ({ faction, adjective, noun, tag }) => {
        const id = faction === 'crustaceanz' ? 0x80000001 : 1;

        expect(tagOf({ id, adjective, noun })).toBe(tag);
    });
});

describe('servers', () => {
    test('uses the build-time URL for the picked faction', () => {
        const env = { PUBLIC_GOPHERZ_URL: 'https://go.test/', PUBLIC_CRUSTACEANZ_URL: 'http://localhost:8102' };

        expect(serverFor('gopherz', env)).toEqual({
            socket: 'wss://go.test/ws',
            stats: 'https://go.test/stats',
            troops: 'https://go.test/troops',
            battles: 'https://go.test/battles',
        });
        expect(serverFor('crustaceanz', env)).toMatchObject({
            socket: 'ws://localhost:8102/ws',
            stats: 'http://localhost:8102/stats',
        });
    });

    test('falls back to the Laravel Cloud servers', () => {
        expect(serverFor('crustaceanz', {}).socket).toBe('wss://crustaceanz.laravel.cloud/ws');
    });
});

describe('coats', () => {
    test('give each faction at least four colors spread over its troops', () => {
        for (const faction of ['gopherz', 'crustaceanz'] as const) {
            const base = faction === 'crustaceanz' ? 0x80000000 : 0;
            const coats = new Set(Array.from({ length: 20 }, (_, i) => coatOf(base + i + 1, faction)));

            expect(coats.size).toBeGreaterThanOrEqual(4);
            expect(COATS[faction].length).toBeGreaterThanOrEqual(4);
        }
    });

    test('ignore the faction bit when picking a coat', () => {
        expect(coatOf(0x80000003, 'crustaceanz')).toBe(coatOf(3, 'crustaceanz'));
    });

    test('recolor only the body and leave eyes, teeth and the pale belly alone', () => {
        const gopherBlue = [0, 190, 230, 255];
        const white = [250, 250, 250, 255];
        const black = [10, 15, 30, 255];
        const belly = [245, 215, 175, 255];
        const pixels = new Uint8ClampedArray([...gopherBlue, ...white, ...black, ...belly]);

        shiftHue(pixels, 195, -80);

        // A cyan near 190° turned by -80° lands near 110°, a clear green.
        const [r, g, b] = pixels.slice(0, 3);
        expect(g).toBeGreaterThan(r + 50);
        expect(g).toBeGreaterThan(b + 50);
        expect([...pixels.slice(4)]).toEqual([...white, ...black, ...belly]);
    });

    test('drain the body to a silver gray when saturation drops', () => {
        const crabOrange = new Uint8ClampedArray([240, 110, 40, 255]);

        shiftHue(crabOrange, 18, 0, 0.08);

        const [r, g, b] = crabOrange;
        expect(r).toBe(240);
        expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(25);
    });

    test('leave strong colors far from the body hue alone', () => {
        const pink = new Uint8ClampedArray([240, 60, 150, 255]);

        shiftHue(pink, 195, 40);

        expect([...pink]).toEqual([240, 60, 150, 255]);
    });
});
