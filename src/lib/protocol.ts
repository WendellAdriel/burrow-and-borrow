// Client side of protocol/PROTOCOL.md. Keep it in step with the golden vectors in protocol/vectors.
import tags from '../../protocol/tags.json';
import type { Arena } from './arenas';

export const PROTOCOL_VERSION = 3;

const FRAME_KIND = 1;
const MINIMAP_KIND = 2;
const MAX_TROOPS = 600;
const MAX_BULLETS = 1024;
const MAX_POWER_UPS = 48;
const MAX_MINIMAP_TROOPS = 2048;
const POSITION_SCALE = 8;

/** Troop record flags. */
export const FLAG = {
    reinforcement: 1,
    shield: 2,
    protected: 4,
    speed: 8,
    rapid: 16,
    damage: 32,
    ricochet: 64,
    overshield: 128,
} as const;
export const CLASSES = ['grunt', 'heavy', 'scout', 'sniper', 'medic'] as const;
export type TroopClass = (typeof CLASSES)[number];
export const POWER_UP_KINDS = ['speed', 'rapid', 'medkit', 'damage', 'ricochet', 'overshield', 'rally'] as const;
export type PowerUpKind = (typeof POWER_UP_KINDS)[number];
/** Frame header flags. */
export const FRAME_LINK_UP = 1;
/** World units in one minimap cell. */
export const MINIMAP_CELL = 32;

export type Faction = 'gopherz' | 'crustaceanz';

export interface Troop {
    id: number;
    x: number;
    y: number;
    angle: number;
    hp: number;
    flags: number;
    adjective: number;
    noun: number;
    /** Index into CLASSES, kept as sent. */
    class: number;
}

export interface Bullet {
    x: number;
    y: number;
    angle: number;
    faction: number;
}

export interface PowerUp {
    id: number;
    kind: number;
    x: number;
    y: number;
}

export interface Frame {
    tick: number;
    flags: number;
    ace: number;
    veteran: number;
    troops: Troop[];
    bullets: Bullet[];
    powerUps: PowerUp[];
}

/** One troop on the minimap, in cells of MINIMAP_CELL units. */
export interface Dot {
    x: number;
    y: number;
    faction: number;
}

export interface Minimap {
    troops: Dot[];
}

export interface View {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Meter {
    runtime: string;
    rssBytes: number;
    cpuPercent: number;
    stepMicros: number;
    tasks: number;
    bytesPerSecond: number;
    troops: number;
    viewers: number;
}

export interface Totals {
    alive: number;
    peakAlive: number;
    fielded: number;
    reinforcements: number;
    kills: number;
    deaths: number;
    shots: number;
    hits: number;
    specials: number;
    specialEffect: number;
    powerUps: number;
    averageLifespanSeconds: number;
    /** Missing on battles saved before classes. */
    classes?: Record<TroopClass, ClassTotals>;
}

export interface ClassTotals {
    fielded: number;
    kills: number;
    deaths: number;
}

export interface Runtime {
    runtime: string;
    peakRssBytes: number;
    averageCpuPercent: number;
    peakCpuPercent: number;
    averageStepMicros: number;
    peakStepMicros: number;
    peakTasks: number;
    peakTroops: number;
}

export interface Ace {
    id: number;
    tag: string;
    faction: Faction;
    class: TroopClass;
    kills: number;
    at: number;
}

export interface Veteran {
    id: number;
    tag: string;
    faction: Faction;
    seconds: number;
}

export interface Battle {
    id: number;
    arena: Arena;
    /** Set while the desert's sandstorm blows. Missing on battles saved before arenas rotated. */
    sandstorm?: boolean;
    /** The crate waiting on the map, or null. */
    airdrop: { x: number; y: number; kind: PowerUpKind } | null;
    startedAt: string;
    endsAt: string;
    linkUp: boolean;
    linkRttMillis?: number;
    averageLinkRttMillis: number;
    viewers: number;
    leadChanges: number;
    biggestLead: { faction: Faction; kills: number } | null;
    factions: Record<Faction, Totals>;
    ace: Ace | null;
    /** Missing on battles saved before classes. */
    classAces?: Record<TroopClass, Ace | null>;
    veteran: Veteran | null;
    runtime: Partial<Record<Faction, Runtime>>;
    meters: Partial<Record<Faction, Meter>>;
}

export type ServerMessage =
    { type: 'welcome'; protocol: number; server: Faction; arena: Arena } | ({ type: 'battle' } & Battle);

const SERVER_MESSAGE_TYPES = new Set(['welcome', 'battle']);
export const FACTIONS: Faction[] = ['gopherz', 'crustaceanz'];

export function factionOf(id: number): Faction {
    return id >>> 31 === 1 ? 'crustaceanz' : 'gopherz';
}

/** The troop's tag, such as "Brave Pincer". */
export function tagOf(troop: Pick<Troop, 'id' | 'adjective' | 'noun'>): string {
    const noun = tags.nouns[factionOf(troop.id)][troop.noun];

    return `${tags.adjectives[troop.adjective] ?? '?'} ${noun ?? '?'}`;
}

class Reader {
    private offset = 0;
    private readonly view: DataView;

    constructor(buffer: ArrayBuffer) {
        this.view = new DataView(buffer);
    }

    u8(): number {
        const value = this.view.getUint8(this.offset);
        this.offset += 1;

        return value;
    }

    u16(): number {
        const value = this.view.getUint16(this.offset, true);
        this.offset += 2;

        return value;
    }

    u32(): number {
        const value = this.view.getUint32(this.offset, true);
        this.offset += 4;

        return value;
    }

    position(): number {
        return this.u16() / POSITION_SCALE;
    }

    angle(): number {
        const units = this.view.getInt16(this.offset, true);
        this.offset += 2;

        return (units * Math.PI) / 32768;
    }

    kind(want: number): void {
        const kind = this.u8();
        if (kind !== want) {
            throw new Error(`message kind ${kind}, want ${want}`);
        }
    }

    end(): void {
        if (this.offset !== this.view.byteLength) {
            throw new Error(`${this.view.byteLength - this.offset} trailing bytes`);
        }
    }
}

function readTroop(reader: Reader): Troop {
    return {
        id: reader.u32(),
        x: reader.position(),
        y: reader.position(),
        angle: reader.angle(),
        hp: reader.u8(),
        flags: reader.u8(),
        adjective: reader.u8(),
        noun: reader.u8(),
        class: reader.u8(),
    };
}

function times<T>(count: number, read: () => T): T[] {
    return Array.from({ length: count }, read);
}

export function decodeFrame(buffer: ArrayBuffer): Frame {
    const reader = new Reader(buffer);
    reader.kind(FRAME_KIND);

    const tick = reader.u32();
    const flags = reader.u8();
    const ace = reader.u32();
    const veteran = reader.u32();
    const troopCount = reader.u16();
    const bulletCount = reader.u16();
    const powerUpCount = reader.u8();
    if (troopCount > MAX_TROOPS || bulletCount > MAX_BULLETS || powerUpCount > MAX_POWER_UPS) {
        throw new Error(
            `frame has ${troopCount} troops, ${bulletCount} bullets and ${powerUpCount} power-ups, over the caps`,
        );
    }

    const troops = times(troopCount, () => readTroop(reader));
    const bullets = times(bulletCount, () => ({
        x: reader.position(),
        y: reader.position(),
        angle: reader.angle(),
        faction: reader.u8(),
    }));
    const powerUps = times(powerUpCount, () => ({
        id: reader.u8(),
        kind: reader.u8(),
        x: reader.position(),
        y: reader.position(),
    }));
    reader.end();

    return { tick, flags, ace, veteran, troops, bullets, powerUps };
}

export function decodeMinimap(buffer: ArrayBuffer): Minimap {
    const reader = new Reader(buffer);
    reader.kind(MINIMAP_KIND);
    const count = reader.u16();
    if (count > MAX_MINIMAP_TROOPS) {
        throw new Error(`minimap has ${count} troops, over ${MAX_MINIMAP_TROOPS}`);
    }
    const troops = times(count, () => ({ x: reader.u8(), y: reader.u8(), faction: reader.u8() }));
    reader.end();

    return { troops };
}

/** Binary messages from a server: a frame or a minimap, told apart by their kind byte. */
export function decodeBinary(buffer: ArrayBuffer): { frame: Frame } | { minimap: Minimap } {
    const kind = new DataView(buffer).getUint8(0);

    return kind === MINIMAP_KIND ? { minimap: decodeMinimap(buffer) } : { frame: decodeFrame(buffer) };
}

export function encodeView({ x, y, w, h }: View): string {
    return JSON.stringify({ type: 'view', x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
}

export function parseServerMessage(text: string): ServerMessage {
    const message: unknown = JSON.parse(text);
    const type = (message as { type?: unknown } | null)?.type;
    if (typeof type !== 'string' || !SERVER_MESSAGE_TYPES.has(type)) {
        throw new Error(`unknown server message type ${String(type)}`);
    }

    return message as ServerMessage;
}
