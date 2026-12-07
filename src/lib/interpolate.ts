import type { Frame, Troop } from './protocol';

/** Farther than any troop walks in one frame, even with Speed: a jump, drawn without sliding. */
const TELEPORT = 200;

/** The troops of `next`, moved back toward where `previous` had them. `alpha` 0 is the previous
 * frame and 1 the next one. Aim turns the short way round, and jumps stay jumps. */
export function interpolate(previous: Frame, next: Frame, alpha: number): Troop[] {
    const t = Math.min(Math.max(alpha, 0), 1);
    const before = new Map(previous.troops.map((troop) => [troop.id, troop]));

    return next.troops.map((troop) => {
        const from = before.get(troop.id);
        if (!from || Math.hypot(troop.x - from.x, troop.y - from.y) > TELEPORT) {
            return troop;
        }
        const turn = Math.atan2(Math.sin(troop.angle - from.angle), Math.cos(troop.angle - from.angle));

        return {
            ...troop,
            x: from.x + (troop.x - from.x) * t,
            y: from.y + (troop.y - from.y) * t,
            angle: from.angle + turn * t,
        };
    });
}
