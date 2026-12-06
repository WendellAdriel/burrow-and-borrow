import type { Input } from './protocol';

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
export function keyboardInput(keys: ReadonlySet<string>, aimAngle: number, firing: boolean, special: boolean): Input {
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
        special: special || keys.has('Space'),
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
