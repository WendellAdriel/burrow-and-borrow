import { describe, expect, test } from 'vitest';
import nameVectors from '../protocol/vectors/names.json';
import { keyboardInput, sendDue, stick } from '../src/lib/controls';
import { interpolate } from '../src/lib/interpolate';
import { isOffensive } from '../src/lib/names';
import { encodeInput, type Frame, type Input, type Player } from '../src/lib/protocol';
import { Prediction, lagFrom, push } from '../src/lib/predict';
import { formatDuration } from '../src/lib/scorecard';
import { OwnShots } from '../src/lib/shots';
import { serverFor } from '../src/lib/servers';
import { COATS, coatOf, shiftHue } from '../src/lib/sprites';

function player(id: number, x: number, y: number, angle = 0): Player {
    return { id, x, y, angle, hp: 100, flags: 0, name: '' };
}

function frame(players: Player[]): Frame {
    return { tick: 1, flags: 0, special: 0, respawn: 0, score: 0, players, bullets: [], powerUps: [] };
}

describe('interpolate', () => {
    test('moves players part of the way from the previous frame to the next', () => {
        const players = interpolate(frame([player(1, 100, 200)]), frame([player(1, 200, 100)]), 0.25);

        expect(players[0]).toMatchObject({ id: 1, x: 125, y: 175 });
    });

    test('turns the short way across the back of the circle', () => {
        const [turned] = interpolate(frame([player(1, 0, 0, 3)]), frame([player(1, 0, 0, -3)]), 0.5);

        expect(Math.abs(turned.angle)).toBeCloseTo(Math.PI, 5);
    });

    test('does not slide a player who respawned or jumped across the map', () => {
        const dead = { ...player(1, 2000, 1000), hp: 0 };
        const [respawned] = interpolate(frame([dead]), frame([player(1, 150, 1000)]), 0.5);
        const [jumped] = interpolate(frame([player(2, 0, 0)]), frame([player(2, 600, 0)]), 0.5);

        expect(respawned.x).toBe(150);
        expect(jumped.x).toBe(600);
    });

    test('shows a player new in the next frame where it is, and stops at the next frame', () => {
        const players = interpolate(frame([]), frame([player(2, 300, 400)]), 0.5);
        const overshoot = interpolate(frame([player(1, 0, 0)]), frame([player(1, 100, 0)]), 3);

        expect(players[0]).toMatchObject({ id: 2, x: 300, y: 400 });
        expect(overshoot[0].x).toBe(100);
    });
});

describe('keyboard and mouse', () => {
    test('W and D walk up and to the right at full power', () => {
        const input = keyboardInput(new Set(['KeyW', 'KeyD']), 1, false);

        expect(input.moveAngle).toBeCloseTo(-Math.PI / 4);
        expect(input).toMatchObject({ movePower: 255, aimAngle: 1, fire: false, special: false });
    });

    test('arrow keys walk too, and opposite keys cancel out', () => {
        expect(keyboardInput(new Set(['ArrowDown']), 0, false).moveAngle).toBeCloseTo(Math.PI / 2);
        expect(keyboardInput(new Set(['KeyA', 'KeyD']), 0, false).movePower).toBe(0);
    });

    test('the mouse button fires and Space uses the special', () => {
        expect(keyboardInput(new Set(['Space']), 0, true)).toMatchObject({ fire: true, special: true });
        expect(keyboardInput(new Set(), 0, false)).toMatchObject({ fire: false, special: false });
    });
});

describe('touch stick', () => {
    test('ignores small movements inside the dead zone', () => {
        expect(stick(5, 5, 60).power).toBe(0);
    });

    test('scales power with distance and caps it at the rim', () => {
        const half = stick(0, 30, 60);

        expect(half.angle).toBeCloseTo(Math.PI / 2);
        expect(half.power).toBeGreaterThan(100);
        expect(half.power).toBeLessThan(160);
        expect(stick(-200, 0, 60)).toMatchObject({ angle: Math.PI, power: 255 });
    });
});

describe('servers', () => {
    test('uses the build-time URL for the picked faction', () => {
        const env = { PUBLIC_GOPHERZ_URL: 'https://go.test/', PUBLIC_CRUSTACEANZ_URL: 'http://localhost:8102' };

        expect(serverFor('gopherz', env)).toEqual({
            socket: 'wss://go.test/ws',
            stats: 'https://go.test/stats',
            leaderboard: 'https://go.test/leaderboard',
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

describe('names', () => {
    test('agrees with both servers on every shared name vector', () => {
        for (const { name, offensive } of nameVectors.cases) {
            expect(isOffensive(name), name).toBe(offensive);
        }
    });
});

describe('sending input', () => {
    const idle: Input = { fire: false, special: false, moveAngle: 0, movePower: 0, aimAngle: 0 };
    const bytes = (input: Partial<Input>) => encodeInput({ ...idle, ...input });

    test('sends the first input at once', () => {
        expect(sendDue(null, bytes({}), 0)).toBe(true);
    });

    test('holds other changes for 25 ms, so a moving mouse sends at most 40 a second', () => {
        expect(sendDue(bytes({}), bytes({ aimAngle: 1 }), 24)).toBe(false);
        expect(sendDue(bytes({}), bytes({ aimAngle: 1 }), 25)).toBe(true);
        expect(sendDue(bytes({ fire: true }), bytes({}), 5)).toBe(false);
    });

    test('sends a new press after 10 ms, so a short tap is not lost', () => {
        expect(sendDue(bytes({ aimAngle: 1 }), bytes({ aimAngle: 2, fire: true }), 10)).toBe(true);
        expect(sendDue(bytes({ fire: true }), bytes({ fire: true, special: true }), 10)).toBe(true);
    });

    test('caps presses at 100 a second, so toggling buttons every frame cannot flood the server', () => {
        expect(sendDue(bytes({ fire: true }), bytes({ special: true }), 9)).toBe(false);
    });

    test('repeats unchanged input every 100 ms as a keepalive', () => {
        expect(sendDue(bytes({ fire: true }), bytes({ fire: true }), 99)).toBe(false);
        expect(sendDue(bytes({ fire: true }), bytes({ fire: true }), 100)).toBe(true);
    });
});

describe('coats', () => {
    test('give each faction at least four colors spread over its players', () => {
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

    test('leave strong colors far from the body hue alone', () => {
        const pink = new Uint8ClampedArray([240, 60, 150, 255]);

        shiftHue(pink, 195, 40);

        expect([...pink]).toEqual([240, 60, 150, 255]);
    });
});

describe('formatDuration', () => {
    test('shows seconds under a minute and minutes with padded seconds after', () => {
        expect(formatDuration(0.2)).toBe('1s');
        expect(formatDuration(59.4)).toBe('59s');
        expect(formatDuration(125)).toBe('2m 05s');
    });
});

describe('prediction', () => {
    test('pushes a player out of obstacles and the arena edge the way the servers do', () => {
        // The big rock at (1500, 1000) has radius 120, so a player of radius 20 stays 140 from its center.
        expect(push(1510, 1000, 20)).toEqual([1640, 1000]);
        // Centered inside the 60-wide wall at x 600..660: equally near left and right, so it leaves by the left.
        expect(push(630, 500, 20)).toEqual([580, 500]);
        // Just off the wall's top left corner: out along the diagonal to 20 from the corner.
        const [x, y] = push(590, 290, 20);
        expect(x).toBeCloseTo(600 - 20 / Math.SQRT2, 6);
        expect(y).toBeCloseTo(300 - 20 / Math.SQRT2, 6);
        expect(push(5, 1999, 20)).toEqual([20, 1980]);
    });

    /** Walks east at full power for `ms`, at 60 frames a second, with the server confirming each
     * position `lag` ms later, offset by `offset` as if the server saw something the client did not. */
    function walk(ms: number, lag: number, offset = 0) {
        const prediction = new Prediction();
        prediction.reset(200, 1000, 0);
        const local: { at: number; x: number }[] = [{ at: 0, x: 200 }];
        let x = 200;
        for (let now = 1000 / 60; now <= ms; now += 1000 / 60) {
            prediction.advance(now, 0, 255, false);
            x = Math.min(x + 260 / 60, 1000);
            local.push({ at: now, x });
            // A server frame every 50 ms, showing where the player was `lag` ago.
            if (Math.round(now) % 50 < 17) {
                const seen = local.findLast((sample) => sample.at <= now - lag) ?? local[0];
                prediction.correct(seen.x + offset, 1000, now, lag);
            }
        }

        return prediction;
    }

    test('moves at once and is not dragged back by frames that agree with it', () => {
        const prediction = walk(1000, 150);

        // 260 units a second for a second, with no correction pulling toward the stale frames.
        expect(prediction.x).toBeGreaterThan(200 + 260 - 8);
        expect(prediction.y).toBe(1000);
    });

    test('closes a gap the server reports within a second', () => {
        const prediction = walk(1000, 150, -30);

        // The server keeps seeing the player 30 units behind the prediction, so the prediction follows it.
        expect(prediction.x).toBeLessThan(200 + 260 - 30 + 5);
        expect(prediction.x).toBeGreaterThan(200 + 260 - 30 - 8);
    });

    test('jumps to the server after a respawn instead of gliding across the map', () => {
        const prediction = new Prediction();
        prediction.reset(2500, 1000, 0);
        prediction.advance(16, 0, 0, false);

        prediction.correct(150, 900, 50, 100);

        expect([prediction.x, prediction.y]).toEqual([150, 900]);
    });

    test('estimates the lag as the median round trip, ignoring one slow ping', () => {
        expect(lagFrom([])).toBeNull();
        expect(lagFrom([120, 900, 110, 130, 125])).toBe(125);
    });
});

describe('own shots', () => {
    // The server has you at (1000, 1000); you are drawn 40 units further east, aiming north.
    const me = { x: 1000, y: 1000 };
    const offset = { x: 40, y: 0 };
    const north = -Math.PI / 2;
    const fresh = { x: 1000, y: 935, angle: north, faction: 0 };

    test('start from where you are drawn and glide onto the server path over 250 ms', () => {
        const shots = new OwnShots();
        shots.update([fresh], 0, me, offset, 1, 0);

        expect(shots.shift([fresh], 0)[0]).toMatchObject({ x: 1040, y: 935 });
        expect(shots.shift([fresh], 125)[0].x).toBeCloseTo(1020, 6);
        expect(shots.shift([fresh], 250)[0].x).toBe(1000);
    });

    test('keep gliding in the next frame, one step further north', () => {
        const shots = new OwnShots();
        shots.update([fresh], 0, me, offset, 1, 0);
        const next = { ...fresh, y: 890 };

        shots.update([next], 0, { x: 1000, y: 1000 }, { x: 0, y: 0 }, 1, 50);

        // Its shift is still the 40 from when it left, 4/5 of the way through, not the new 0.
        expect(shots.shift([next], 50)[0].x).toBeCloseTo(1032, 6);
    });

    test("leave the other faction's bullets and your teammates' bullets alone", () => {
        const enemy = { ...fresh, faction: 1 };
        const beside = { ...fresh, x: 1030 };
        const behind = { ...fresh, y: 1065 };
        const far = { ...fresh, y: 700 };
        const shots = new OwnShots();

        shots.update([enemy, beside, behind, far], 0, me, offset, 1, 0);

        expect(shots.shift([enemy, beside, behind, far], 0)).toEqual([enemy, beside, behind, far]);
    });
});
