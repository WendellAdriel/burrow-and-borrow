// Writes protocol/maps/<arena>.json: the five battlefields, each generated once from a fixed seed.
// Obstacles, terrain and power-ups are placed on the Gopherz half and mirrored onto the Crustaceanz
// half, and airdrops land on the center line, so neither side gets better ground.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const mapsDir = fileURLToPath(new URL('../protocol/maps/', import.meta.url));

const WIDTH = 8000;
const HEIGHT = 5000;
const EDGE = 120;
/** Room between obstacles, so a troop (radius 20, a Heavy 40) always walks between them. */
const GAP = 70;
const SPAWN = { x: 80, y: 2000, w: 300, h: 1000 };
/** Nothing grows this close to a spawn zone, so new troops walk straight out. */
const SPAWN_CLEARING = 350;
const POWER_UP_PAIRS = 12;
/** Kinds the map's spots cycle through. Ricochet and Overshield only come in airdrops. */
// Phase 4 of the classes and arenas plan adds medkit, rally and damage to the cycle.
const SPOT_KINDS = ['speed', 'rapid'];
/** One airdrop every 10 minutes, on the center line where both sides are as far. */
const AIRDROP_Y = [2500, 1300, 3700, 800, 4200, 2500];

// Mulberry32, so the same seed always writes the same map.
function random(seed) {
    let state = seed;

    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function bounds(o) {
    return o.kind === 'circle'
        ? { left: o.x - o.r, top: o.y - o.r, right: o.x + o.r, bottom: o.y + o.r }
        : { left: o.x, top: o.y, right: o.x + o.w, bottom: o.y + o.h };
}

function apart(a, b, gap) {
    const p = bounds(a);
    const q = bounds(b);

    return p.right + gap <= q.left || q.right + gap <= p.left || p.bottom + gap <= q.top || q.bottom + gap <= p.top;
}

const half = { left: EDGE, right: WIDTH / 2 - GAP, top: EDGE, bottom: HEIGHT - EDGE };
const spawnClearing = {
    kind: 'rect',
    x: SPAWN.x - SPAWN_CLEARING,
    y: SPAWN.y - SPAWN_CLEARING,
    w: SPAWN.w + 2 * SPAWN_CLEARING,
    h: SPAWN.h + 2 * SPAWN_CLEARING,
};
const mirror = (o) => (o.kind === 'circle' ? { ...o, x: WIDTH - o.x } : { ...o, x: WIDTH - o.x - o.w });

/** Builds one arena: `layout` places obstacles and zones on the Gopherz half with the helpers. */
function arena(name, seed, layout, traits = {}) {
    const rand = random(seed);
    const between = (low, high) => Math.round(low + rand() * (high - low));
    const placed = [];
    const zones = [];
    const fits = (o) => {
        const b = bounds(o);
        if (b.left < half.left || b.right > half.right || b.top < half.top || b.bottom > half.bottom) {
            return false;
        }

        return apart(o, spawnClearing, 0) && placed.every((other) => apart(o, other, GAP));
    };
    const place = (make, count) => {
        for (let placedCount = 0, tries = 0; placedCount < count && tries < count * 200; tries++) {
            const o = make();
            if (fits(o) && zones.every((zone) => apart(o, { ...zone, kind: 'rect' }, GAP))) {
                placed.push(o);
                placedCount++;
            }
        }
    };
    const zone = (kind, make, count) => {
        for (let placedCount = 0, tries = 0; placedCount < count && tries < count * 200; tries++) {
            const z = { kind: 'rect', ...make() };
            if (fits(z) && zones.every((other) => apart(z, { ...other, kind: 'rect' }, GAP * 3))) {
                zones.push({ kind, x: z.x, y: z.y, w: z.w, h: z.h });
                placedCount++;
            }
        }
    };

    layout({ between, rand, place, zone });

    const spots = [];
    for (let tries = 0; spots.length < POWER_UP_PAIRS && tries < 5000; tries++) {
        const spot = { kind: 'circle', x: between(700, 3600), y: between(300, 4700), r: 40 };
        if (fits(spot) && spots.every((other) => Math.hypot(other.x - spot.x, other.y - spot.y) > 700)) {
            spots.push(spot);
        }
    }

    const obstacles = placed
        .flatMap((o) => [o, mirror(o)])
        .map(({ kind, x, y, w, h, r }) => (kind === 'circle' ? { kind, x, y, r } : { kind, x, y, w, h }));
    // Gopherz owns even IDs and Crustaceanz odd ones, so each side owns the spot on its own half.
    const powerUps = spots.flatMap((spot, i) => {
        const kind = SPOT_KINDS[i % SPOT_KINDS.length];

        return [
            { id: i * 2, kind, x: spot.x, y: spot.y },
            { id: i * 2 + 1, kind, x: WIDTH - spot.x, y: spot.y },
        ];
    });

    const map = {
        arena: name,
        width: WIDTH,
        height: HEIGHT,
        spawns: { gopherz: SPAWN, crustaceanz: { ...SPAWN, x: WIDTH - SPAWN.x - SPAWN.w } },
        obstacles,
        powerUps,
        zones: zones.flatMap((z) => [z, { ...mirror({ ...z, kind: 'rect' }), kind: z.kind }]),
        airdrops: AIRDROP_Y.map((y) => ({ x: WIDTH / 2, y })),
        fog: traits.fog ?? false,
        sandstorm: traits.sandstorm ?? false,
    };
    writeFileSync(`${mapsDir}${name}.json`, `${JSON.stringify(map, null, 4)}\n`);
    console.log(`${name}: ${obstacles.length} obstacles, ${map.zones.length} zones, ${powerUps.length} power-ups`);
}

mkdirSync(mapsDir, { recursive: true });

// Groves of trees, then logs and rocks between them. The seed and order are the original map's.
arena('forest', 20261207, ({ between, rand, place }) => {
    for (let grove = 0; grove < 16; grove++) {
        const cx = between(900, 3700);
        const cy = between(400, 4600);
        place(
            () => ({ kind: 'circle', x: cx + between(-320, 320), y: cy + between(-320, 320), r: between(100, 140) }),
            4,
        );
    }
    place(() => {
        const log = rand() < 0.5 ? { w: 60, h: between(240, 420) } : { w: between(240, 420), h: 60 };

        return { kind: 'rect', x: between(600, 3700), y: between(200, 4600), ...log };
    }, 26);
    place(() => ({ kind: 'circle', x: between(600, 3800), y: between(200, 4800), r: between(30, 55) }), 40);
});

// Open dunes: a few rock outcrops and long sightlines, cut short by sandstorms.
arena(
    'desert',
    20261208,
    ({ between, place }) => {
        for (let outcrop = 0; outcrop < 8; outcrop++) {
            const cx = between(900, 3600);
            const cy = between(500, 4500);
            place(
                () => ({ kind: 'circle', x: cx + between(-200, 200), y: cy + between(-200, 200), r: between(60, 110) }),
                3,
            );
        }
        place(() => ({ kind: 'circle', x: between(600, 3800), y: between(200, 4800), r: between(25, 45) }), 18);
    },
    { sandstorm: true },
);

// Frozen lakes where troops slide, between rocks and pines.
arena('snow', 20261209, ({ between, place, zone }) => {
    zone(
        'ice',
        () => ({ x: between(800, 3200), y: between(300, 4200), w: between(400, 700), h: between(300, 600) }),
        5,
    );
    for (let grove = 0; grove < 10; grove++) {
        const cx = between(900, 3700);
        const cy = between(400, 4600);
        place(
            () => ({ kind: 'circle', x: cx + between(-250, 250), y: cy + between(-250, 250), r: between(100, 130) }),
            3,
        );
    }
    place(() => ({ kind: 'circle', x: between(600, 3800), y: between(200, 4800), r: between(30, 60) }), 30);
});

// Pools of water that slow troops, dense trees, and fog over everything.
arena(
    'swamp',
    20261210,
    ({ between, rand, place, zone }) => {
        zone(
            'water',
            () => ({ x: between(800, 3200), y: between(300, 4200), w: between(300, 600), h: between(300, 600) }),
            6,
        );
        for (let grove = 0; grove < 14; grove++) {
            const cx = between(900, 3700);
            const cy = between(400, 4600);
            place(
                () => ({
                    kind: 'circle',
                    x: cx + between(-300, 300),
                    y: cy + between(-300, 300),
                    r: between(100, 140),
                }),
                3,
            );
        }
        place(() => {
            const log = rand() < 0.5 ? { w: 60, h: between(200, 360) } : { w: between(200, 360), h: 60 };

            return { kind: 'rect', x: between(600, 3700), y: between(200, 4600), ...log };
        }, 16);
    },
    { fog: true },
);

// Broken walls and pillars, so fights happen up close.
arena('ruins', 20261211, ({ between, rand, place }) => {
    place(() => {
        const wall = rand() < 0.5 ? { w: 60, h: between(300, 700) } : { w: between(300, 700), h: 60 };

        return { kind: 'rect', x: between(600, 3700), y: between(200, 4600), ...wall };
    }, 60);
    place(() => ({ kind: 'circle', x: between(600, 3800), y: between(200, 4800), r: between(35, 60) }), 30);
});
