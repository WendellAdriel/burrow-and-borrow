import { describe, expect, test } from 'vitest';
import frameVectors from '../protocol/vectors/frame.json';
import inputVectors from '../protocol/vectors/input.json';
import textVectors from '../protocol/vectors/text.json';
import { decodeFrame, encodeInput, encodeJoin, factionOf, parseServerMessage, type Input } from '../src/lib/protocol';

function bytes(hex: string): ArrayBuffer {
    return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16)).buffer;
}

function hex(data: Uint8Array): string {
    return Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');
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

describe('input', () => {
    const encodable = inputVectors.cases.filter((vector) => 'value' in vector);

    test.each(encodable)('encodes $name', ({ value, hex: expected }) => {
        expect(hex(encodeInput(value as Input))).toBe(expected);
    });
});

describe('text messages', () => {
    test('join carries the name', () => {
        expect(JSON.parse(encodeJoin('Ada'))).toEqual(textVectors.client[0]);
    });

    test.each(textVectors.server)('parses $type', (message) => {
        expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
    });

    test('rejects an unknown type', () => {
        expect(() => parseServerMessage('{"type":"teleport"}')).toThrow();
    });
});
