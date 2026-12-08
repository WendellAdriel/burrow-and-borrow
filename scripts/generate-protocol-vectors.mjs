// Writes protocol/vectors/*.json. This encoder is separate from src/lib/protocol.ts on purpose,
// so the vectors check every codec, including the client's, against an independent implementation.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const vectorsDir = fileURLToPath(new URL('../protocol/vectors/', import.meta.url));
const tags = JSON.parse(readFileSync(new URL('../protocol/tags.json', import.meta.url), 'utf8'));
for (const [faction, nouns] of Object.entries(tags.nouns)) {
    for (const adjective of tags.adjectives) {
        for (const noun of nouns) {
            if (Buffer.byteLength(`${adjective} ${noun}`) > 16) {
                throw new Error(`the ${faction} tag "${adjective} ${noun}" is over 16 bytes`);
            }
        }
    }
}

const PROTOCOL = 3;
const MAX_POSITION = 8191.875;
const SCALE = 8;
const FRAME_CAPS = { troops: 600, bullets: 1024, powerUps: 48 };
const LINK_CAPS = { troops: 1024, events: 4096 };
const MINIMAP_CAP = 2048;
const MINIMAP_CELL = 32;
const REINFORCEMENT = 1;
const SHIELD = 2;
const PROTECTED = 4;
const SPEED = 8;
const RAPID = 16;
const DAMAGE = 32;
const RICOCHET = 64;
const OVERSHIELD = 128;
const CLASSES = ['grunt', 'heavy', 'scout', 'sniper', 'medic'];
const ARENAS = ['forest', 'desert', 'snow', 'swamp', 'ruins'];
/** Power-up IDs of the airdrop: Gopherz owns the even one and Crustaceanz the odd one. */
const AIRDROP_IDS = [254, 255];
const CRUSTACEAN = 0x80000000;
const EVENT_TYPES = { bullet: 1, special: 2, claim: 3, pickup: 4, spawn: 5, hit: 6, kill: 7 };

function roundHalfAway(value) {
    const magnitude = Math.abs(value);
    let rounded = Math.floor(magnitude);
    if (magnitude - rounded >= 0.5) {
        rounded += 1;
    }

    return value < 0 ? -rounded : rounded;
}

function fixed(value) {
    if (Number.isNaN(value)) {
        return 0;
    }

    return roundHalfAway(Math.min(Math.max(value, 0), MAX_POSITION) * SCALE);
}

// Wraps with a bit mask, unlike the client's modulo, so a wrap bug cannot hide in both.
function angleUnits(angle) {
    const scaled = (angle * 32768) / Math.PI;
    if (!Number.isFinite(scaled) || Math.abs(scaled) >= 2 ** 62) {
        return 0;
    }
    const low16 = Number(BigInt(roundHalfAway(scaled)) & 0xffffn);

    return low16 >= 32768 ? low16 - 65536 : low16;
}

const decodedPosition = (value) => fixed(value) / SCALE;
const decodedAngle = (angle) => (angleUnits(angle) * Math.PI) / 32768;

// A troop's minimap cell; NaN and negatives land in cell 0, like positions.
function cell(value) {
    return Number.isNaN(value) ? 0 : Math.min(Math.floor(Math.max(value, 0) / MINIMAP_CELL), 255);
}

class Writer {
    bytes = [];

    u8(value) {
        this.bytes.push(value & 0xff);
    }

    u16(value) {
        this.u8(value);
        this.u8(value >>> 8);
    }

    u32(value) {
        this.u16(value & 0xffff);
        this.u16(value >>> 16);
    }

    position(value) {
        this.u16(fixed(value));
    }

    angle(value) {
        this.u16(angleUnits(value) & 0xffff);
    }

    hex() {
        return Buffer.from(this.bytes).toString('hex');
    }
}

function writeTroop(writer, troop) {
    writer.u32(troop.id);
    writer.position(troop.x);
    writer.position(troop.y);
    writer.angle(troop.angle);
    writer.u8(troop.hp);
    writer.u8(troop.flags);
    writer.u8(troop.adjective);
    writer.u8(troop.noun);
    writer.u8(troop.class);
}

function decodedTroop(troop) {
    return { ...troop, x: decodedPosition(troop.x), y: decodedPosition(troop.y), angle: decodedAngle(troop.angle) };
}

function troop(id, x, y, extra = {}) {
    return {
        id,
        x,
        y,
        angle: 0,
        hp: 100,
        flags: 0,
        adjective: id % tags.adjectives.length,
        noun: id % 24,
        class: 0,
        ...extra,
    };
}

function writeBullet(writer, bullet) {
    writer.position(bullet.x);
    writer.position(bullet.y);
    writer.angle(bullet.angle);
    writer.u8(bullet.faction);
}

function writePowerUp(writer, powerUp) {
    writer.u8(powerUp.id);
    writer.u8(powerUp.kind);
    writer.position(powerUp.x);
    writer.position(powerUp.y);
}

function frameWriter(frame) {
    const writer = new Writer();
    writer.u8(1);
    writer.u32(frame.tick);
    writer.u8(frame.flags);
    writer.u32(frame.ace);
    writer.u32(frame.veteran);
    writer.u16(frame.troops.length);
    writer.u16(frame.bullets.length);
    writer.u8(frame.powerUps.length);
    frame.troops.forEach((t) => writeTroop(writer, t));
    frame.bullets.forEach((b) => writeBullet(writer, b));
    frame.powerUps.forEach((p) => writePowerUp(writer, p));

    return writer;
}

function frameCase(name, value) {
    const capped = {
        ...value,
        troops: value.troops.slice(0, FRAME_CAPS.troops),
        bullets: value.bullets.slice(0, FRAME_CAPS.bullets),
        powerUps: value.powerUps.slice(0, FRAME_CAPS.powerUps),
    };
    const decoded = {
        ...capped,
        troops: capped.troops.map(decodedTroop),
        bullets: capped.bullets.map((b) => ({
            ...b,
            x: decodedPosition(b.x),
            y: decodedPosition(b.y),
            angle: decodedAngle(b.angle),
        })),
        powerUps: capped.powerUps.map((p) => ({ ...p, x: decodedPosition(p.x), y: decodedPosition(p.y) })),
    };

    return { name, value, decoded, hex: frameWriter(capped).hex() };
}

function emptyFrame(troops = []) {
    return { tick: 1, flags: 0, ace: 0, veteran: 0, troops, bullets: [], powerUps: [] };
}

function negativeHalfUnitAngle() {
    for (let units = -1000; units > -2000; units--) {
        const angle = ((units - 0.5) * Math.PI) / 32768;
        if ((angle * 32768) / Math.PI === units - 0.5) {
            return angle;
        }
    }
    throw new Error('no angle lands exactly on a negative half unit');
}

const gopher = troop(7, 3200.5, 1800.25, {
    angle: 0.75,
    hp: 250,
    flags: SPEED | DAMAGE,
    adjective: 2,
    noun: 0,
    class: 1,
});
const crab = troop(CRUSTACEAN + 3, 3300, 1790.125, {
    angle: -1.25,
    hp: 40,
    flags: REINFORCEMENT | SHIELD | RAPID | RICOCHET | OVERSHIELD,
    adjective: 55,
    noun: 23,
    class: 4,
});

const frames = {
    cases: [
        frameCase('a view with both factions, the ace and the veteran', {
            tick: 41,
            flags: 1,
            ace: 7,
            veteran: CRUSTACEAN + 3,
            troops: [
                gopher,
                crab,
                troop(12, 3150, 1840, { angle: 3, flags: PROTECTED, class: 2 }),
                troop(13, 3160, 1850, { hp: 60, class: 3 }),
            ],
            bullets: [
                { x: 3220, y: 1810, angle: 0.75, faction: 0 },
                { x: 3280, y: 1795, angle: 2.5, faction: 1 },
            ],
            powerUps: [
                { id: 0, kind: 1, x: 3050, y: 1700 },
                { id: 5, kind: 2, x: 3400, y: 1900 },
                { id: 8, kind: 3, x: 3100, y: 1750 },
                { id: 11, kind: 7, x: 3350, y: 1880 },
                { id: AIRDROP_IDS[1], kind: 6, x: 4000, y: 1300 },
            ],
        }),
        frameCase('an empty view while the link is down', { ...emptyFrame(), tick: 900, ace: 31 }),
        frameCase('positions clamp and angles wrap', {
            ...emptyFrame([
                { ...crab, x: -3, y: MAX_POSITION, angle: Math.PI, hp: 0 },
                troop(CRUSTACEAN + 9, 9000, 10.0625, { angle: -Math.PI / 2 }),
                troop(22, 8000, 5000, { angle: 7 }),
                troop(23, 0.0625, 4999.9375, { angle: negativeHalfUnitAngle() }),
                troop(24, 10, 10, { angle: 1e20, flags: 0xff, class: 0xff }),
                // Scaled past 2^62 with nonzero low bits: encoders write 0.
                troop(25, 10, 10, { angle: ((2 ** 62 + 1024) * Math.PI) / 32768 }),
                // Scaled near 2^40: encoders keep the low 16 bits, so wrapping through 32 bits fails.
                troop(26, 10, 10, { angle: ((2 ** 40 + 12345) * Math.PI) / 32768 }),
            ]),
            tick: 4294967295,
            ace: 4294967295,
        }),
        frameCase('encoders drop entities over the caps', {
            ...emptyFrame(Array.from({ length: 605 }, (_, i) => troop(i + 1, 100 + i * 12, 500 + i * 7))),
            flags: 1,
            bullets: Array.from({ length: 1030 }, (_, i) => ({
                x: 200 + i * 7,
                y: 300 + i * 4,
                angle: -i * 0.05,
                faction: i % 2,
            })),
            powerUps: Array.from({ length: 50 }, (_, i) => ({ id: i, kind: (i % 7) + 1, x: 100 + i * 150, y: 900 })),
        }),
    ],
};

const validFrameHex = frames.cases[0].hex;
frames.invalid = [
    { name: 'wrong kind', hex: `02${validFrameHex.slice(2)}` },
    { name: 'truncated', hex: validFrameHex.slice(0, -2) },
    { name: 'trailing bytes', hex: `${validFrameHex}00` },
    {
        name: 'too many troops',
        hex: frameWriter(emptyFrame(Array.from({ length: 601 }, (_, i) => troop(i + 1, 100, 100)))).hex(),
    },
    {
        name: 'too many bullets',
        hex: frameWriter({
            ...emptyFrame(),
            bullets: Array.from({ length: 1025 }, () => ({ x: 10, y: 10, angle: 0, faction: 0 })),
        }).hex(),
    },
    {
        name: 'too many power-ups',
        hex: frameWriter({
            ...emptyFrame(),
            powerUps: Array.from({ length: 49 }, (_, i) => ({ id: i, kind: 1, x: 10, y: 10 })),
        }).hex(),
    },
];

function minimapWriter(troops) {
    const writer = new Writer();
    writer.u8(2);
    writer.u16(troops.length);
    for (const t of troops) {
        writer.u8(cell(t.x));
        writer.u8(cell(t.y));
        writer.u8(t.faction);
    }

    return writer;
}

function minimapCase(name, troops) {
    const capped = troops.slice(0, MINIMAP_CAP);
    const decoded = { troops: capped.map((t) => ({ x: cell(t.x), y: cell(t.y), faction: t.faction })) };

    return { name, value: { troops }, decoded, hex: minimapWriter(capped).hex() };
}

const minimaps = {
    cases: [
        minimapCase('troops of both factions', [
            { x: 3210, y: 1800.5, faction: 0 },
            { x: 31.9, y: 32, faction: 1 },
            { x: 7999, y: 4999, faction: 1 },
        ]),
        minimapCase('no troops', []),
        minimapCase('cells clamp at the edges', [
            { x: -5, y: 9000, faction: 0 },
            { x: 8191.875, y: Number.NaN, faction: 1 },
        ]),
        minimapCase(
            'encoders drop troops over the cap',
            Array.from({ length: 2050 }, (_, i) => ({ x: (i * 37) % 8000, y: (i * 53) % 5000, faction: i % 2 })),
        ),
    ],
};
const validMinimapHex = minimaps.cases[0].hex;
minimaps.invalid = [
    { name: 'wrong kind', hex: `01${validMinimapHex.slice(2)}` },
    { name: 'truncated', hex: validMinimapHex.slice(0, -2) },
    { name: 'trailing bytes', hex: `${validMinimapHex}00` },
    {
        name: 'too many troops',
        hex: minimapWriter(Array.from({ length: 2049 }, () => ({ x: 0, y: 0, faction: 0 }))).hex(),
    },
];

function writeEvent(writer, event) {
    writer.u8(EVENT_TYPES[event.type]);
    switch (event.type) {
        case 'bullet':
            writer.u32(event.bulletId);
            writer.u32(event.shooterId);
            writer.position(event.x);
            writer.position(event.y);
            writer.angle(event.angle);
            writer.u8(event.class);
            writer.u8(event.flags);
            break;
        case 'special':
            writer.u32(event.troopId);
            break;
        case 'claim':
        case 'pickup':
            writer.u8(event.powerUpId);
            writer.u32(event.troopId);
            break;
        case 'spawn':
            writer.u8(event.powerUpId);
            break;
        case 'hit':
        case 'kill':
            writer.u32(event.bulletId);
            writer.u32(event.shooterId);
            writer.u32(event.victimId);
            break;
    }
}

function linkWriter(tick) {
    const writer = new Writer();
    writer.u8(16);
    writer.u32(tick.tick);
    writer.u16(tick.troops.length);
    tick.troops.forEach((t) => writeTroop(writer, t));
    writer.u16(tick.events.length);
    tick.events.forEach((event) => writeEvent(writer, event));

    return writer;
}

function linkCase(name, value) {
    const decoded = {
        ...value,
        troops: value.troops.map(decodedTroop),
        events: value.events.map((event) =>
            event.type === 'bullet'
                ? {
                      ...event,
                      x: decodedPosition(event.x),
                      y: decodedPosition(event.y),
                      angle: decodedAngle(event.angle),
                  }
                : event,
        ),
    };

    return { name, value, decoded, hex: linkWriter(value).hex() };
}

const everyEvent = [
    { type: 'bullet', bulletId: 501, shooterId: 7, x: 3220, y: 1810, angle: 0.75, class: 3, flags: 96 },
    { type: 'special', troopId: 7 },
    { type: 'claim', powerUpId: 1, troopId: 7 },
    { type: 'pickup', powerUpId: 0, troopId: 12 },
    { type: 'spawn', powerUpId: 2 },
    { type: 'hit', bulletId: CRUSTACEAN + 88, shooterId: CRUSTACEAN + 3, victimId: 12 },
    { type: 'kill', bulletId: CRUSTACEAN + 88, shooterId: CRUSTACEAN + 3, victimId: 12 },
];
const validLinkHex = linkWriter({ tick: 41, troops: [gopher], events: everyEvent }).hex();
const links = {
    cases: [
        linkCase('troops and every event', { tick: 41, troops: [gopher, troop(12, 3150, 1840)], events: everyEvent }),
        linkCase('empty tick', { tick: 0, troops: [], events: [] }),
        linkCase('crustacean troops clamp and wrap', {
            tick: 4294967295,
            troops: [
                { ...crab, x: 9000, y: -1, angle: Math.PI },
                troop(CRUSTACEAN + 9, 10.0625, MAX_POSITION, { angle: -7 }),
            ],
            events: [
                {
                    type: 'bullet',
                    bulletId: CRUSTACEAN + 1,
                    shooterId: CRUSTACEAN + 9,
                    x: 9000,
                    y: 0,
                    angle: -Math.PI,
                    class: 1,
                    flags: 0,
                },
                {
                    type: 'bullet',
                    bulletId: CRUSTACEAN + 2,
                    shooterId: CRUSTACEAN + 9,
                    x: 10,
                    y: 10,
                    angle: -1e20,
                    class: 0xff,
                    flags: 0xff,
                },
            ],
        }),
    ],
    invalid: [
        { name: 'wrong kind', hex: `01${validLinkHex.slice(2)}` },
        { name: 'truncated', hex: validLinkHex.slice(0, -2) },
        { name: 'trailing bytes', hex: `${validLinkHex}00` },
        {
            name: 'unknown event type',
            hex: linkWriter({ tick: 1, troops: [], events: [] }).hex().slice(0, -4) + '0100' + '09',
        },
        {
            name: 'too many troops',
            hex: linkWriter({
                tick: 1,
                troops: Array.from({ length: LINK_CAPS.troops + 1 }, (_, i) => troop(i + 1, 10, 10)),
                events: [],
            }).hex(),
        },
        {
            name: 'too many events',
            hex: linkWriter({
                tick: 1,
                troops: [],
                events: Array.from({ length: LINK_CAPS.events + 1 }, () => ({ type: 'spawn', powerUpId: 1 })),
            }).hex(),
        },
    ],
};

const totals = (overrides) => ({
    alive: 20,
    peakAlive: 34,
    fielded: 52,
    reinforcements: 12,
    kills: 30,
    deaths: 32,
    shots: 900,
    hits: 210,
    specials: 14,
    specialEffect: 6,
    powerUps: 5,
    averageLifespanSeconds: 42.5,
    classes: {
        grunt: { fielded: 34, kills: 20, deaths: 21 },
        heavy: { fielded: 4, kills: 3, deaths: 2 },
        scout: { fielded: 5, kills: 1, deaths: 4 },
        sniper: { fielded: 5, kills: 5, deaths: 2 },
        medic: { fielded: 4, kills: 1, deaths: 3 },
    },
    ...overrides,
});
const gopherzMeter = {
    runtime: 'go1.27.4',
    rssBytes: 41943040,
    cpuPercent: 12.5,
    stepMicros: 85.25,
    tasks: 64,
    bytesPerSecond: 180000,
    troops: 23,
    viewers: 3,
};
const crustaceanzMeter = { ...gopherzMeter, runtime: 'rust1.100.1', rssBytes: 18874368, cpuPercent: 9.75, tasks: 31 };
const gopherzRuntime = {
    runtime: 'go1.27.4',
    peakRssBytes: 52428800,
    averageCpuPercent: 14.5,
    peakCpuPercent: 31,
    averageStepMicros: 310.5,
    peakStepMicros: 1280,
    peakTroops: 180,
    peakTasks: 260,
};
const crustaceanzRuntime = { ...gopherzRuntime, runtime: 'rust1.100.1', peakRssBytes: 33554432, peakTasks: 210 };
const ace = { id: 12, tag: 'Brave Gopher', faction: 'gopherz', class: 'grunt', kills: 9, at: 1290.5 };
const sniperAce = {
    id: CRUSTACEAN + 4,
    tag: 'Calm Crab',
    faction: 'crustaceanz',
    class: 'sniper',
    kills: 5,
    at: 2004.25,
};
const classAces = { grunt: ace, heavy: null, scout: null, sniper: sniperAce, medic: null };
const noClassAces = { grunt: null, heavy: null, scout: null, sniper: null, medic: null };
const veteran = { id: CRUSTACEAN + 31, tag: 'Calm Crab', faction: 'crustaceanz', seconds: 812.25 };
const battle = {
    id: 1796659200,
    arena: ARENAS[(1796659200 / 3600) % ARENAS.length],
    sandstorm: false,
    airdrop: { x: 4000, y: 1300, kind: 'overshield' },
    startedAt: '2026-12-07T16:00:00Z',
    endsAt: '2026-12-07T17:00:00Z',
    linkUp: true,
    linkRttMillis: 37.1,
    averageLinkRttMillis: 38.4,
    viewers: 12,
    leadChanges: 3,
    biggestLead: { faction: 'gopherz', kills: 9 },
    factions: { gopherz: totals({}), crustaceanz: totals({ kills: 32, deaths: 30, specialEffect: 11 }) },
    ace,
    classAces,
    veteran,
    runtime: { gopherz: gopherzRuntime, crustaceanz: crustaceanzRuntime },
    meters: { gopherz: gopherzMeter, crustaceanz: crustaceanzMeter },
};
const quietBattle = {
    ...battle,
    linkUp: false,
    linkRttMillis: undefined,
    leadChanges: 0,
    biggestLead: null,
    ace: null,
    classAces: noClassAces,
    veteran: null,
    airdrop: null,
    meters: { gopherz: gopherzMeter },
};
delete quietBattle.linkRttMillis;

const text = {
    viewer: [{ type: 'view', x: 3200, y: 1800, w: 1600, h: 900 }],
    server: [
        { type: 'welcome', protocol: PROTOCOL, server: 'gopherz', arena: 'snow' },
        { type: 'battle', ...battle },
        { type: 'battle', ...quietBattle },
    ],
    link: [
        { type: 'hello', protocol: PROTOCOL, faction: 'crustaceanz' },
        {
            type: 'stats',
            battle: 1796659200,
            process: '4f1c9a2e',
            final: false,
            totals: totals({}),
            ace,
            classAces: { ...noClassAces, grunt: ace },
            veteran: null,
            viewers: 4,
            meter: gopherzMeter,
            runtime: gopherzRuntime,
            lead: { changes: 3, biggest: { faction: 'gopherz', kills: 9 } },
        },
        {
            type: 'stats',
            battle: 1796659200,
            process: '9b0d1e77',
            final: true,
            totals: totals({ kills: 32 }),
            ace: null,
            classAces: { ...noClassAces, sniper: sniperAce },
            veteran,
            viewers: 0,
            meter: crustaceanzMeter,
            runtime: crustaceanzRuntime,
        },
    ],
    stats: [battle, quietBattle],
    troops: [
        {
            status: 201,
            body: {
                id: CRUSTACEAN + 45,
                tag: 'Brave Pincer',
                faction: 'crustaceanz',
                class: 'heavy',
                x: 7700.5,
                y: 2410,
            },
        },
        { status: 429, body: { message: 'wait before adding another heavy', retryAfterMillis: 400 } },
        { status: 409, body: { message: 'Crustaceanz is at its cap of 200 troops' } },
        { status: 422, body: { message: 'unknown class, use grunt, heavy, scout, sniper or medic' } },
    ],
};

// Both ends of each list and one pair across factions, so each repo reads the same words.
const tagVectors = {
    cases: [
        { faction: 'gopherz', adjective: 0, noun: 0, tag: `${tags.adjectives[0]} ${tags.nouns.gopherz[0]}` },
        {
            faction: 'crustaceanz',
            adjective: tags.adjectives.length - 1,
            noun: tags.nouns.crustaceanz.length - 1,
            tag: `${tags.adjectives.at(-1)} ${tags.nouns.crustaceanz.at(-1)}`,
        },
        { faction: 'crustaceanz', adjective: 2, noun: 0, tag: `${tags.adjectives[2]} ${tags.nouns.crustaceanz[0]}` },
    ],
};

// A battle's arena is its UTC hour since 1970 modulo the five arenas, so both servers agree. The
// modulo never goes negative, so an hour before 1970 still names an arena.
const arenaVectors = {
    order: ARENAS,
    classes: CLASSES,
    cases: [-3601, -3600, -1, 0, 3600, 1796659200, 1796662800, 1796677200, 1796677200 + 3599, 1796691600].map(
        (battle) => ({
            battle,
            arena: ARENAS[((Math.floor(battle / 3600) % ARENAS.length) + ARENAS.length) % ARENAS.length],
        }),
    ),
};

rmSync(vectorsDir, { recursive: true, force: true });
mkdirSync(vectorsDir, { recursive: true });
for (const [file, vectors] of Object.entries({
    frame: frames,
    minimap: minimaps,
    link: links,
    tags: tagVectors,
    arenas: arenaVectors,
    text,
})) {
    writeFileSync(`${vectorsDir}${file}.json`, `${JSON.stringify(vectors, null, 4)}\n`);
}
