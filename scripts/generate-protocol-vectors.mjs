// Writes protocol/vectors/*.json. This encoder is separate from src/lib/protocol.ts on purpose,
// so the vectors check every codec, including the client's, against an independent implementation.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const vectorsDir = fileURLToPath(new URL('../protocol/vectors/', import.meta.url));

const MAX_POSITION = 4095.9375;
const MAX_NAME_BYTES = 16;
const FRAME_CAPS = { players: 96, bullets: 256, powerUps: 16 };
const HUMAN = 1;
const SHIELD = 2;
const PROTECTED = 4;
const SPEED = 8;
const RAPID = 16;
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

    return roundHalfAway(Math.min(Math.max(value, 0), MAX_POSITION) * 16);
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

function cutName(name) {
    const bytes = Buffer.from(name, 'utf8');
    let end = Math.min(bytes.length, MAX_NAME_BYTES);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
        end--;
    }

    return bytes.subarray(0, end);
}

function clampPower(power) {
    return Math.min(Math.max(roundHalfAway(power), 0), 255);
}

function decodedPosition(value) {
    return fixed(value) / 16;
}

function decodedAngle(angle) {
    return (angleUnits(angle) * Math.PI) / 32768;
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

    raw(bytes) {
        this.bytes.push(...bytes);
    }

    hex() {
        return Buffer.from(this.bytes).toString('hex');
    }
}

function writePlayer(writer, player) {
    writer.u32(player.id);
    writer.position(player.x);
    writer.position(player.y);
    writer.angle(player.angle);
    writer.u8(player.hp);
    writer.u8(player.flags);
    if (player.flags & HUMAN) {
        const name = player.nameBytes ?? cutName(player.name);
        writer.u8(name.length);
        writer.raw(name);
    }
}

function decodedPlayer(player) {
    return {
        ...player,
        x: decodedPosition(player.x),
        y: decodedPosition(player.y),
        angle: decodedAngle(player.angle),
        name: player.flags & HUMAN ? cutName(player.name).toString('utf8') : '',
    };
}

function bot(id, x, y, angle = 0) {
    return { id, x, y, angle, hp: 100, flags: 0, name: '' };
}

function frameWriter(frame) {
    const writer = new Writer();
    writer.u8(1);
    writer.u32(frame.tick);
    writer.u8(frame.flags);
    writer.u8(frame.special);
    writer.u8(frame.respawn);
    writer.u32(frame.score);
    writer.u16(frame.players.length);
    writer.u16(frame.bullets.length);
    writer.u8(frame.powerUps.length);
    frame.players.forEach((player) => writePlayer(writer, player));
    for (const bullet of frame.bullets) {
        writer.position(bullet.x);
        writer.position(bullet.y);
        writer.angle(bullet.angle);
        writer.u8(bullet.faction);
    }
    for (const powerUp of frame.powerUps) {
        writer.u8(powerUp.id);
        writer.u8(powerUp.kind);
        writer.position(powerUp.x);
        writer.position(powerUp.y);
    }

    return writer;
}

function frameCase(name, value) {
    const capped = {
        ...value,
        players: value.players.slice(0, FRAME_CAPS.players),
        bullets: value.bullets.slice(0, FRAME_CAPS.bullets),
        powerUps: value.powerUps.slice(0, FRAME_CAPS.powerUps),
    };
    const decoded = {
        ...capped,
        players: capped.players.map(decodedPlayer),
        bullets: capped.bullets.map((bullet) => ({
            ...bullet,
            x: decodedPosition(bullet.x),
            y: decodedPosition(bullet.y),
            angle: decodedAngle(bullet.angle),
        })),
        powerUps: capped.powerUps.map((powerUp) => ({
            ...powerUp,
            x: decodedPosition(powerUp.x),
            y: decodedPosition(powerUp.y),
        })),
    };

    return { name, value, decoded, hex: frameWriter(capped).hex() };
}

function emptyFrame(players) {
    return { tick: 1, flags: 0, special: 0, respawn: 0, score: 0, players, bullets: [], powerUps: [] };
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

const ada = { id: 7, x: 1000.5, y: 1000.25, angle: 0.75, hp: 100, flags: HUMAN | SPEED, name: 'Ada' };
const zoe = { id: CRUSTACEAN + 3, x: 1100, y: 990, angle: -1.25, hp: 40, flags: HUMAN | SHIELD | RAPID, name: 'Zoë' };

const frames = {
    cases: [
        frameCase('alive player sees both factions', {
            tick: 41,
            flags: 1,
            special: 0,
            respawn: 0,
            score: 31,
            players: [ada, zoe, { ...bot(12, 950, 1040, 3), flags: PROTECTED }],
            bullets: [
                { x: 1020, y: 1010, angle: 0.75, faction: 0 },
                { x: 1080, y: 995, angle: 2.5, faction: 1 },
            ],
            powerUps: [
                { id: 0, kind: 1, x: 450, y: 1000 },
                { id: 5, kind: 2, x: 1500, y: 1500 },
            ],
        }),
        frameCase('dead player waits to respawn while the link is down', {
            ...emptyFrame([{ ...ada, hp: 0, flags: HUMAN }]),
            tick: 900,
            special: 150,
            respawn: 25,
            score: 4294967295,
        }),
        frameCase('positions clamp and angles wrap', {
            ...emptyFrame([
                { ...zoe, x: -3, y: MAX_POSITION, angle: Math.PI, hp: 0 },
                { ...bot(CRUSTACEAN + 9, 5000, 10.03125, -Math.PI / 2) },
                { ...bot(22, 3000, 2000, 7) },
                { ...bot(23, 0.03125, 1999.96875, negativeHalfUnitAngle()) },
                { ...bot(24, 10, 10, 1e20) },
                { ...ada, id: 25, name: 'aaaaaaaaaaaaaaaë' },
                { ...ada, id: 26, name: 'Zoë Zoë Zoë Zoë' },
            ]),
            tick: 4294967295,
        }),
        frameCase('encoders drop entities over the caps', {
            ...emptyFrame(Array.from({ length: 100 }, (_, i) => bot(i + 1, 100 + i * 25, 500 + i * 10, i * 0.1))),
            flags: 1,
            bullets: Array.from({ length: 260 }, (_, i) => ({
                x: 200 + i * 10,
                y: 300 + i * 5,
                angle: -i * 0.05,
                faction: i % 2,
            })),
            powerUps: Array.from({ length: 20 }, (_, i) => ({ id: i, kind: (i % 2) + 1, x: 100 + i * 140, y: 900 })),
        }),
    ],
};

const validFrameHex = frames.cases[0].hex;
frames.invalid = [
    { name: 'wrong kind', hex: `02${validFrameHex.slice(2)}` },
    { name: 'truncated', hex: validFrameHex.slice(0, -2) },
    { name: 'trailing bytes', hex: `${validFrameHex}00` },
    { name: 'no players', hex: frameWriter(emptyFrame([])).hex() },
    {
        name: 'too many players',
        hex: frameWriter(emptyFrame(Array.from({ length: 97 }, (_, i) => bot(i + 1, 100, 100)))).hex(),
    },
    {
        name: 'too many bullets',
        hex: frameWriter({
            ...emptyFrame([bot(1, 100, 100)]),
            bullets: Array.from({ length: 257 }, () => ({ x: 10, y: 10, angle: 0, faction: 0 })),
        }).hex(),
    },
    {
        name: 'too many power-ups',
        hex: frameWriter({
            ...emptyFrame([bot(1, 100, 100)]),
            powerUps: Array.from({ length: 17 }, (_, i) => ({ id: i, kind: 1, x: 10, y: 10 })),
        }).hex(),
    },
    {
        name: 'name over 16 bytes',
        hex: frameWriter(emptyFrame([{ ...ada, nameBytes: Buffer.from('abcdefghijklmnopq') }])).hex(),
    },
    { name: 'name is not UTF-8', hex: frameWriter(emptyFrame([{ ...ada, nameBytes: [0xff, 0xfe] }])).hex() },
];

function inputWriter(input) {
    const writer = new Writer();
    writer.u8(1);
    writer.u8((input.fire ? 1 : 0) | (input.special ? 2 : 0));
    writer.angle(input.moveAngle);
    writer.u8(clampPower(input.movePower));
    writer.angle(input.aimAngle);

    return writer;
}

function inputCase(name, value) {
    const decoded = {
        ...value,
        moveAngle: decodedAngle(value.moveAngle),
        movePower: clampPower(value.movePower),
        aimAngle: decodedAngle(value.aimAngle),
    };

    return { name, value, decoded, hex: inputWriter(value).hex() };
}

const keyboardInput = { fire: true, special: false, moveAngle: Math.PI / 2, movePower: 255, aimAngle: 0.3 };
const validInputHex = inputWriter(keyboardInput).hex();
const inputs = {
    cases: [
        inputCase('keyboard walks and fires', keyboardInput),
        inputCase('standing still uses the special', {
            fire: false,
            special: true,
            moveAngle: 0,
            movePower: 0,
            aimAngle: -2.5,
        }),
        inputCase('touch joystick at half power aims at pi', {
            fire: false,
            special: false,
            moveAngle: -0.75,
            movePower: 128,
            aimAngle: Math.PI,
        }),
        inputCase('aim on a negative half unit rounds away from zero', {
            fire: true,
            special: false,
            moveAngle: 0,
            movePower: 255,
            aimAngle: negativeHalfUnitAngle(),
        }),
        inputCase('joystick power past the ends clamps', {
            fire: false,
            special: false,
            moveAngle: 1,
            movePower: 300.4,
            aimAngle: 1,
        }),
        inputCase('joystick power rounds', {
            fire: false,
            special: false,
            moveAngle: 1,
            movePower: 127.5,
            aimAngle: 1,
        }),
        {
            name: 'decoders ignore unknown button bits',
            decoded: { ...inputCase('', keyboardInput).decoded },
            hex: `01fd${validInputHex.slice(4)}`,
        },
    ],
    invalid: [
        { name: 'too short', hex: validInputHex.slice(0, -2) },
        { name: 'too long', hex: `${validInputHex}00` },
        { name: 'wrong kind', hex: `02${validInputHex.slice(2)}` },
    ],
};

function writeEvent(writer, event) {
    writer.u8(EVENT_TYPES[event.type]);
    switch (event.type) {
        case 'bullet':
            writer.u32(event.bulletId);
            writer.u32(event.shooterId);
            writer.position(event.x);
            writer.position(event.y);
            writer.angle(event.angle);
            break;
        case 'special':
            writer.u32(event.playerId);
            break;
        case 'claim':
        case 'pickup':
            writer.u8(event.powerUpId);
            writer.u32(event.playerId);
            break;
        case 'spawn':
            writer.u8(event.powerUpId);
            break;
        case 'hit':
            writer.u32(event.bulletId);
            writer.u32(event.shooterId);
            writer.u32(event.victimId);
            break;
        case 'kill':
            writer.u32(event.shooterId);
            writer.u32(event.victimId);
            break;
    }
}

function linkWriter(tick) {
    const writer = new Writer();
    writer.u8(16);
    writer.u32(tick.tick);
    writer.u16(tick.players.length);
    tick.players.forEach((player) => writePlayer(writer, player));
    writer.u16(tick.events.length);
    tick.events.forEach((event) => writeEvent(writer, event));

    return writer;
}

function linkCase(name, value) {
    const decoded = {
        ...value,
        players: value.players.map(decodedPlayer),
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
    { type: 'bullet', bulletId: 501, shooterId: 7, x: 1020, y: 1010, angle: 0.75 },
    { type: 'special', playerId: 7 },
    { type: 'claim', powerUpId: 1, playerId: 7 },
    { type: 'pickup', powerUpId: 0, playerId: 12 },
    { type: 'spawn', powerUpId: 2 },
    { type: 'hit', bulletId: CRUSTACEAN + 88, shooterId: CRUSTACEAN + 3, victimId: 12 },
    { type: 'kill', shooterId: CRUSTACEAN + 3, victimId: 12 },
];
const validLinkHex = linkWriter({ tick: 41, players: [ada], events: everyEvent }).hex();
const links = {
    cases: [
        linkCase('players and every event', { tick: 41, players: [ada, bot(12, 950, 1040, 3)], events: everyEvent }),
        linkCase('empty tick', { tick: 0, players: [], events: [] }),
        linkCase('crustacean players clamp and wrap', {
            tick: 4294967295,
            players: [
                { ...zoe, x: 5000, y: -1, angle: Math.PI },
                bot(CRUSTACEAN + 9, 10.03125, 4095.9375, -7),
                { ...zoe, id: CRUSTACEAN + 10, name: 'ééééééééé' },
            ],
            events: [
                { type: 'bullet', bulletId: CRUSTACEAN + 1, shooterId: CRUSTACEAN + 9, x: 5000, y: 0, angle: -Math.PI },
                { type: 'bullet', bulletId: CRUSTACEAN + 2, shooterId: CRUSTACEAN + 9, x: 10, y: 10, angle: -1e20 },
            ],
        }),
    ],
    invalid: [
        { name: 'wrong kind', hex: `01${validLinkHex.slice(2)}` },
        { name: 'truncated', hex: validLinkHex.slice(0, -2) },
        { name: 'trailing bytes', hex: `${validLinkHex}00` },
        {
            name: 'unknown event type',
            hex: linkWriter({ tick: 1, players: [], events: [] }).hex().slice(0, -4) + '0100' + '09',
        },
        {
            name: 'too many players',
            hex: linkWriter({
                tick: 1,
                players: Array.from({ length: 129 }, (_, i) => bot(i + 1, 10, 10)),
                events: [],
            }).hex(),
        },
        {
            name: 'too many events',
            hex: linkWriter({
                tick: 1,
                players: [],
                events: Array.from({ length: 1025 }, () => ({ type: 'spawn', powerUpId: 1 })),
            }).hex(),
        },
        {
            name: 'name over 16 bytes',
            hex: linkWriter({
                tick: 1,
                players: [{ ...ada, nameBytes: Buffer.from('abcdefghijklmnopq') }],
                events: [],
            }).hex(),
        },
        {
            name: 'name is not UTF-8',
            hex: linkWriter({ tick: 1, players: [{ ...ada, nameBytes: [0xc3] }], events: [] }).hex(),
        },
    ],
};

const gopherzMeter = {
    runtime: 'go1.27.4',
    rssBytes: 41943040,
    cpuPercent: 12.5,
    stepMicros: 85.25,
    tasks: 64,
    bytesPerSecond: 180000,
    players: 23,
};
const crustaceanzMeter = {
    runtime: 'rust1.100.1',
    rssBytes: 18874368,
    cpuPercent: 9.75,
    stepMicros: 61.5,
    tasks: 31,
    bytesPerSecond: 176000,
    players: 21,
};
const text = {
    client: [{ type: 'join', name: 'Ada' }],
    server: [
        { type: 'welcome', protocol: 1, id: 7, faction: 'gopherz', name: 'Ada' },
        { type: 'death', killer: 'Ferris #3', killerFaction: 'crustaceanz' },
        {
            type: 'scores',
            factions: {
                gopherz: { score: 120, players: 21, humans: 1 },
                crustaceanz: { score: 95, players: 20, humans: 0 },
            },
            top: [
                { name: 'Ada', faction: 'gopherz', score: 31, bot: false },
                { name: 'Ferris #3', faction: 'crustaceanz', score: 22, bot: true },
            ],
        },
        { type: 'meter', gopherz: gopherzMeter, crustaceanz: crustaceanzMeter, linkRttMillis: 44.5 },
        { type: 'meter', gopherz: gopherzMeter },
    ],
    link: [
        { type: 'hello', protocol: 1, faction: 'crustaceanz' },
        { type: 'scores', players: [{ id: CRUSTACEAN + 3, name: 'Ferris #3', score: 22, bot: true }] },
        { type: 'meter', meter: crustaceanzMeter },
    ],
    stats: [
        {
            linkUp: true,
            linkRttMillis: 37.1,
            factions: {
                gopherz: { score: 120, players: 21, humans: 1 },
                crustaceanz: { score: 95, players: 21, humans: 0 },
            },
            meters: { gopherz: gopherzMeter, crustaceanz: crustaceanzMeter },
        },
        {
            linkUp: false,
            factions: {
                gopherz: { score: 120, players: 20, humans: 0 },
                crustaceanz: { score: 0, players: 0, humans: 0 },
            },
            meters: { gopherz: gopherzMeter },
        },
    ],
};

// Hand-picked, so every repo's filter is held to the same answers, including on non-ASCII digits and
// combining marks, where language runtimes disagree.
const names = {
    cases: [
        ...['n.a.z.i', 'sh1t head', 'f u c k', 'fu2ck', 'Big Ass', 'WH0RE', 'nazis'].map((name) => ({
            name,
            offensive: true,
        })),
        { name: 'fu\uff12ck', offensive: true },
        { name: 'fu\u0663ck', offensive: true },
        { name: 'sh\u0130t', offensive: true },
        { name: 'f\u0345 u c k', offensive: true },
        ...['Push It', 'Cass', 'Peacock', 'Scunthorpe', 'Ferris', 'Ada', 'Nazir', 'Zoe\u0308'].map((name) => ({
            name,
            offensive: false,
        })),
    ],
};

mkdirSync(vectorsDir, { recursive: true });
for (const [file, vectors] of Object.entries({ frame: frames, input: inputs, link: links, names, text })) {
    writeFileSync(`${vectorsDir}${file}.json`, `${JSON.stringify(vectors, null, 4)}\n`);
}
