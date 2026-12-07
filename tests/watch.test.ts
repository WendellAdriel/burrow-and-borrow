import { describe, expect, test } from 'vitest';
import { MAP_SIZE as map } from '../src/lib/arenas';
import { busiest, clampCamera, fromMinimap, pan, viewOf, viewDue } from '../src/lib/camera';
import { classOf } from '../src/lib/classes';
import { addTroop } from '../src/lib/reinforce';

describe('camera', () => {
    test('dragging moves the map with the pointer, at the zoom', () => {
        const camera = pan({ x: 4000, y: 2500 }, { dx: 100, dy: -50 }, 0.5, { w: 1600, h: 900 });

        expect(camera).toEqual({ x: 3800, y: 2600 });
    });

    test('stops at the map edges, and centers a view wider than the map', () => {
        expect(clampCamera({ x: -500, y: 99_999 }, { w: 1600, h: 900 })).toEqual({ x: 800, y: map.height - 450 });
        expect(clampCamera({ x: 10, y: 10 }, { w: 9000, h: 900 })).toEqual({ x: map.width / 2, y: 450 });
    });

    test('a minimap tap points at the same spot of the map', () => {
        expect(fromMinimap({ x: 60, y: 30 }, { w: 240, h: 150 })).toEqual({ x: 2000, y: 1000 });
    });

    test('opens on the part of the map with the most troops', () => {
        // Cells of 32 units: two troops near (6420, 2420) outnumber the one at (100, 100).
        const dots = [
            { x: 3, y: 3, faction: 0 },
            { x: 200, y: 75, faction: 0 },
            { x: 201, y: 76, faction: 1 },
        ];

        expect(busiest(dots)).toEqual({ x: 6800, y: 2800 });
        expect(busiest([])).toBeNull();
    });

    test('the view is the top left corner and size around the camera', () => {
        expect(viewOf({ x: 1000, y: 600 }, { w: 400, h: 300 })).toEqual({ x: 800, y: 450, w: 400, h: 300 });
    });
});

describe('view messages', () => {
    const view = { x: 0, y: 0, w: 1600, h: 900 };
    const moved = { ...view, x: 8 };

    test('follow a camera that moved, at most ten a second', () => {
        expect(viewDue(null, view, 0)).toBe(true);
        expect(viewDue({ view, at: 1000 }, moved, 1099)).toBe(false);
        expect(viewDue({ view, at: 1000 }, moved, 1100)).toBe(true);
    });

    test('repeat a still view every 10 s to keep the socket open', () => {
        expect(viewDue({ view, at: 1000 }, view, 10_999)).toBe(false);
        expect(viewDue({ view, at: 1000 }, view, 11_000)).toBe(true);
    });
});

describe('adding a troop', () => {
    const answer = (status: number, body?: unknown) => async () =>
        new Response(body === undefined ? null : JSON.stringify(body), { status });

    test('returns the new troop to show', async () => {
        const troop = {
            id: 2147483693,
            tag: 'Brave Pincer',
            faction: 'crustaceanz',
            class: 'heavy',
            x: 7700.5,
            y: 2410,
        };

        expect(await addTroop('https://crab.test/troops', 'grunt', answer(201, troop))).toEqual({
            kind: 'added',
            troop,
        });
    });

    test('says how long to wait, and when the side is full', async () => {
        const wait = await addTroop('/troops', 'grunt', answer(429, { message: 'Slow down.', retryAfterMillis: 400 }));
        const full = await addTroop('/troops', 'grunt', answer(409, { message: 'The side is full.' }));

        expect(wait).toEqual({ kind: 'wait', millis: 400 });
        expect(full).toEqual({ kind: 'full' });
    });

    test('waits a second on a 429 a proxy sent without a body', async () => {
        expect(await addTroop('/troops', 'grunt', answer(429))).toEqual({ kind: 'wait', millis: 1000 });
        expect(await addTroop('/troops', 'grunt', answer(201))).toMatchObject({ kind: 'error' });
    });

    test('reports a refusal or a network failure as an error', async () => {
        const refused = await addTroop('/troops', 'grunt', answer(403));
        const offline = await addTroop('/troops', 'grunt', async () => {
            throw new TypeError('Failed to fetch');
        });

        expect(refused.kind).toBe('error');
        expect(offline.kind).toBe('error');
    });

    test('posts with no body, so the browser sends no preflight', async () => {
        let sent: RequestInit | undefined;
        await addTroop('/troops', 'grunt', async (_url, init) => {
            sent = init;

            return new Response(null, { status: 409 });
        });

        expect(sent).toEqual({ method: 'POST' });
    });

    test('asks for the chosen class in the query string', async () => {
        let url = '';
        await addTroop('https://go.test/troops', 'sniper', async (sentTo) => {
            url = sentTo;

            return new Response(null, { status: 409 });
        });

        expect(url).toBe('https://go.test/troops?class=sniper');
    });
});

describe('classes', () => {
    test('read an unknown wire class as a grunt', () => {
        expect([0, 1, 4, 9].map(classOf)).toEqual(['grunt', 'heavy', 'medic', 'grunt']);
    });
});
