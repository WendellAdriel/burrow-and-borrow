import type { Input } from './protocol';

/** The protocol asks for input at least this often, which also keeps Cloud from closing an idle socket. */
export const RESEND_MS = 100;
/** Other changes go out at most 40 times a second, well inside the servers' message budget. */
const MIN_SEND_MS = 25;
/** A new press waits only this long, so toggling buttons every frame stays at 100 a second. */
const MIN_PRESS_MS = 10;

/** The share of a stick's radius that counts as resting. */
const DEAD_ZONE = 0.15;

const DIRECTIONS: Record<string, [number, number]> = {
    KeyW: [0, -1],
    ArrowUp: [0, -1],
    KeyS: [0, 1],
    ArrowDown: [0, 1],
    KeyA: [-1, 0],
    ArrowLeft: [-1, 0],
    KeyD: [1, 0],
    ArrowRight: [1, 0],
};

/** Desktop controls: WASD or arrows walk, the mouse aims, the button fires, and Space uses the special. */
export function keyboardInput(keys: ReadonlySet<string>, aimAngle: number, firing: boolean): Input {
    let dx = 0;
    let dy = 0;
    for (const key of keys) {
        const direction = DIRECTIONS[key];
        if (direction) {
            dx += direction[0];
            dy += direction[1];
        }
    }
    const moving = dx !== 0 || dy !== 0;

    return {
        fire: firing,
        special: keys.has('Space'),
        moveAngle: moving ? Math.atan2(dy, dx) : 0,
        movePower: moving ? 255 : 0,
        aimAngle,
    };
}

/** A touch stick pushed `dx`, `dy` from its center: the direction and a 0..255 power that is 0 in
 * the dead zone and full at the rim. */
export function stick(dx: number, dy: number, radius: number): { angle: number; power: number } {
    const reach = Math.min(Math.hypot(dx, dy) / radius, 1);
    if (reach <= DEAD_ZONE) {
        return { angle: 0, power: 0 };
    }

    return { angle: Math.atan2(dy, dx), power: Math.round(((reach - DEAD_ZONE) / (1 - DEAD_ZONE)) * 255) };
}

/** Whether encoded input should go out `elapsedMs` after the `last` send: a new fire or special press
 * after MIN_PRESS_MS, so a short tap is not lost, other changes after MIN_SEND_MS, and unchanged input as a keepalive. */
export function sendDue(last: Uint8Array | null, next: Uint8Array, elapsedMs: number): boolean {
    if (!last) {
        return true;
    }
    if (next.every((byte, index) => byte === last[index])) {
        return elapsedMs >= RESEND_MS;
    }

    // Byte 1 holds the fire and special flags.
    return elapsedMs >= ((next[1] & ~last[1]) !== 0 ? MIN_PRESS_MS : MIN_SEND_MS);
}
