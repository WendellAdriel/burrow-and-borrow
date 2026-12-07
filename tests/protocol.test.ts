import { describe, expect, test } from 'vitest';
import arenaVectors from '../protocol/vectors/arenas.json';
import frameVectors from '../protocol/vectors/frame.json';
import minimapVectors from '../protocol/vectors/minimap.json';
import textVectors from '../protocol/vectors/text.json';
import { ARENAS, arenaFor } from '../src/lib/arenas';
import {
    CLASSES,
    decodeBinary,
    decodeFrame,
    decodeMinimap,
    encodeView,
    factionOf,
    parseServerMessage,
} from '../src/lib/protocol';

function bytes(hex: string): ArrayBuffer {
    return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16)).buffer;
}

describe('frames', () => {
    test.each(frameVectors.cases)('decodes $name', ({ decoded, hex }) => {
        expect(decodeFrame(bytes(hex))).toEqual(decoded);
    });

    test.each(frameVectors.invalid)('rejects $name', ({ hex }) => {
        expect(() => decodeFrame(bytes(hex))).toThrow();
    });

    test('the ID top bit names the faction', () => {
        expect(factionOf(7)).toBe('gopherz');
        expect(factionOf(0x80000003)).toBe('crustaceanz');
    });
});

describe('minimap', () => {
    test.each(minimapVectors.cases)('decodes $name', ({ decoded, hex }) => {
        expect(decodeMinimap(bytes(hex))).toEqual(decoded);
    });

    test.each(minimapVectors.invalid)('rejects $name', ({ hex }) => {
        expect(() => decodeMinimap(bytes(hex))).toThrow();
    });

    test('binary messages are told apart by their kind', () => {
        expect(decodeBinary(bytes(minimapVectors.cases[0].hex))).toHaveProperty('minimap');
        expect(decodeBinary(bytes(frameVectors.cases[0].hex))).toHaveProperty('frame');
    });
});

describe('text messages', () => {
    test('view carries the visible part of the map', () => {
        expect(JSON.parse(encodeView({ x: 3200.4, y: 1799.6, w: 1600, h: 900 }))).toEqual(textVectors.viewer[0]);
    });

    test.each(textVectors.server)('parses $type', (message) => {
        expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
    });

    test('rejects an unknown type', () => {
        expect(() => parseServerMessage('{"type":"teleport"}')).toThrow();
    });
});

describe('arenas', () => {
    test.each(arenaVectors.cases)('battle $battle is fought in the $arena', ({ battle, arena }) => {
        expect(arenaFor(battle)).toBe(arena);
    });

    test('the client lists the arenas and classes in the protocol order', () => {
        expect(ARENAS).toEqual(arenaVectors.order);
        expect(CLASSES).toEqual(arenaVectors.classes);
    });
});
