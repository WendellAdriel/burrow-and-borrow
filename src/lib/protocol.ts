// Client side of protocol/PROTOCOL.md. Keep it in step with the golden vectors in protocol/vectors.
export const PROTOCOL_VERSION = 1;

const FRAME_KIND = 1;
const INPUT_KIND = 1;
const MAX_PLAYERS = 96;
const MAX_BULLETS = 256;
const MAX_POWER_UPS = 16;
const MAX_NAME_BYTES = 16;

/** Player record flags. */
export const FLAG = { human: 1, shield: 2, protected: 4, speed: 8, rapid: 16 } as const;
/** Frame header flags. */
export const FRAME_LINK_UP = 1;
export const MAX_HP = 100;

export type Faction = 'gopherz' | 'crustaceanz';

export interface Player {
    id: number;
    x: number;
    y: number;
    angle: number;
    hp: number;
    flags: number;
    name: string;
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
    special: number;
    respawn: number;
    score: number;
    players: Player[];
    bullets: Bullet[];
    powerUps: PowerUp[];
}

export interface Input {
    fire: boolean;
    special: boolean;
    moveAngle: number;
    movePower: number;
    aimAngle: number;
}

export interface Meter {
    runtime: string;
    rssBytes: number;
    cpuPercent: number;
    stepMicros: number;
    tasks: number;
    bytesPerSecond: number;
    players: number;
}

export interface FactionScore {
    score: number;
    players: number;
    humans: number;
}

export type ServerMessage =
    | { type: 'welcome'; protocol: number; id: number; faction: Faction; name: string }
    | { type: 'death'; killer: string; killerFaction: Faction }
    | {
          type: 'scores';
          factions: Record<Faction, FactionScore>;
          top: { name: string; faction: Faction; score: number; bot: boolean }[];
      }
    | { type: 'meter'; gopherz?: Meter; crustaceanz?: Meter; linkRttMillis?: number }
    | { type: 'pong' };

const SERVER_MESSAGE_TYPES = new Set(['welcome', 'death', 'scores', 'meter', 'pong']);
const utf8 = new TextDecoder('utf-8', { fatal: true });

export function factionOf(id: number): Faction {
    return id >>> 31 === 1 ? 'crustaceanz' : 'gopherz';
}

function roundHalfAway(value: number): number {
    return Math.sign(value) * Math.round(Math.abs(value));
}

function angleUnits(angle: number): number {
    const units = roundHalfAway((angle * 32768) / Math.PI);

    return ((((units + 32768) % 65536) + 65536) % 65536) - 32768;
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
        return this.u16() / 16;
    }

    angle(): number {
        const units = this.view.getInt16(this.offset, true);
        this.offset += 2;

        return (units * Math.PI) / 32768;
    }

    name(): string {
        const length = this.u8();
        if (length > MAX_NAME_BYTES) {
            throw new Error(`name of ${length} bytes is over the ${MAX_NAME_BYTES} byte limit`);
        }
        if (this.offset + length > this.view.byteLength) {
            throw new RangeError('name runs past the end of the message');
        }
        const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.offset, length);
        this.offset += length;

        return utf8.decode(bytes);
    }

    end(): void {
        if (this.offset !== this.view.byteLength) {
            throw new Error(`${this.view.byteLength - this.offset} trailing bytes`);
        }
    }
}

function readPlayer(reader: Reader): Player {
    const id = reader.u32();
    const x = reader.position();
    const y = reader.position();
    const angle = reader.angle();
    const hp = reader.u8();
    const flags = reader.u8();
    const name = flags & FLAG.human ? reader.name() : '';

    return { id, x, y, angle, hp, flags, name };
}

function times<T>(count: number, read: () => T): T[] {
    return Array.from({ length: count }, read);
}

export function decodeFrame(buffer: ArrayBuffer): Frame {
    const reader = new Reader(buffer);
    const kind = reader.u8();
    if (kind !== FRAME_KIND) {
        throw new Error(`frame kind ${kind}, want ${FRAME_KIND}`);
    }

    const tick = reader.u32();
    const flags = reader.u8();
    const special = reader.u8();
    const respawn = reader.u8();
    const score = reader.u32();
    const playerCount = reader.u16();
    const bulletCount = reader.u16();
    const powerUpCount = reader.u8();
    if (playerCount === 0 || playerCount > MAX_PLAYERS) {
        throw new Error(`frame has ${playerCount} players, want 1 to ${MAX_PLAYERS}`);
    }
    if (bulletCount > MAX_BULLETS || powerUpCount > MAX_POWER_UPS) {
        throw new Error(`frame has ${bulletCount} bullets and ${powerUpCount} power-ups, over the caps`);
    }

    const players = times(playerCount, () => readPlayer(reader));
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

    return { tick, flags, special, respawn, score, players, bullets, powerUps };
}

export function encodeInput({ fire, special, moveAngle, movePower, aimAngle }: Input): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(7);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, INPUT_KIND);
    view.setUint8(1, (fire ? 1 : 0) | (special ? 2 : 0));
    view.setInt16(2, angleUnits(moveAngle), true);
    view.setUint8(4, Math.min(Math.max(roundHalfAway(movePower), 0), 255));
    view.setInt16(5, angleUnits(aimAngle), true);

    return bytes;
}

export function encodeJoin(name: string): string {
    return JSON.stringify({ type: 'join', name });
}

/** Asks the server for a `pong` after its next frame, to time the round trip a frame shows. */
export function encodePing(): string {
    return JSON.stringify({ type: 'ping' });
}

export function parseServerMessage(text: string): ServerMessage {
    const message: unknown = JSON.parse(text);
    const type = (message as { type?: unknown } | null)?.type;
    if (typeof type !== 'string' || !SERVER_MESSAGE_TYPES.has(type)) {
        throw new Error(`unknown server message type ${String(type)}`);
    }

    return message as ServerMessage;
}
