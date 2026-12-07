// Writes protocol/map.json: the battlefield, generated once from a fixed seed. Obstacles and
// power-ups are placed on the Gopherz half and mirrored onto the Crustaceanz half, so neither side
// gets better ground.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const mapFile = fileURLToPath(new URL('../protocol/map.json', import.meta.url));

const WIDTH = 8000;
const HEIGHT = 5000;
const EDGE = 120;
/** Room between obstacles, so a troop (radius 20) always walks between them. */
const GAP = 70;
const SPAWN = { x: 80, y: 2000, w: 300, h: 1000 };
/** Nothing grows this close to a spawn zone, so new troops walk straight out. */
const SPAWN_CLEARING = 350;
const POWER_UP_PAIRS = 12;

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

const rand = random(20261207);
const between = (low, high) => Math.round(low + rand() * (high - low));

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
const placed = [];

function fits(o) {
    const b = bounds(o);
    if (b.left < half.left || b.right > half.right || b.top < half.top || b.bottom > half.bottom) {
        return false;
    }

    return apart(o, spawnClearing, 0) && placed.every((other) => apart(o, other, GAP));
}

function place(make, count) {
    for (let placedCount = 0, tries = 0; placedCount < count && tries < count * 200; tries++) {
        const o = make();
        if (fits(o)) {
            placed.push(o);
            placedCount++;
        }
    }
}

// Groves of trees, then logs and rocks between them.
for (let grove = 0; grove < 16; grove++) {
    const cx = between(900, 3700);
    const cy = between(400, 4600);
    place(() => ({ kind: 'circle', x: cx + between(-320, 320), y: cy + between(-320, 320), r: between(100, 140) }), 4);
}
place(() => {
    const log = rand() < 0.5 ? { w: 60, h: between(240, 420) } : { w: between(240, 420), h: 60 };

    return { kind: 'rect', x: between(600, 3700), y: between(200, 4600), ...log };
}, 26);
place(() => ({ kind: 'circle', x: between(600, 3800), y: between(200, 4800), r: between(30, 55) }), 40);

const spots = [];
for (let tries = 0; spots.length < POWER_UP_PAIRS && tries < 5000; tries++) {
    const spot = { kind: 'circle', x: between(700, 3600), y: between(300, 4700), r: 40 };
    if (fits(spot) && spots.every((other) => Math.hypot(other.x - spot.x, other.y - spot.y) > 700)) {
        spots.push(spot);
    }
}

const mirror = (o) => (o.kind === 'circle' ? { ...o, x: WIDTH - o.x } : { ...o, x: WIDTH - o.x - o.w });
const obstacles = placed
    .flatMap((o) => [o, mirror(o)])
    .map(({ kind, x, y, w, h, r }) => (kind === 'circle' ? { kind, x, y, r } : { kind, x, y, w, h }));
// Gopherz owns even IDs and Crustaceanz odd ones, so each side owns the spot on its own half.
const powerUps = spots.flatMap((spot, i) => {
    const kind = i % 2 === 0 ? 'speed' : 'rapid';

    return [
        { id: i * 2, kind, x: spot.x, y: spot.y },
        { id: i * 2 + 1, kind, x: WIDTH - spot.x, y: spot.y },
    ];
});

const map = {
    width: WIDTH,
    height: HEIGHT,
    spawns: { gopherz: SPAWN, crustaceanz: { ...SPAWN, x: WIDTH - SPAWN.x - SPAWN.w } },
    obstacles,
    powerUps,
};
writeFileSync(mapFile, `${JSON.stringify(map, null, 4)}\n`);
console.log(`${obstacles.length} obstacles, ${powerUps.length} power-ups`);
