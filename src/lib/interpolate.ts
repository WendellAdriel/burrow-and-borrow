import type { Frame, Player } from './protocol';

/** Farther than anyone walks in one frame, even with Speed: a jump like a respawn, drawn without sliding. */
const TELEPORT = 200;

/** The players of `next`, moved back toward where `previous` had them. `alpha` 0 is the previous
 * frame and 1 the next one. Aim turns the short way round, and respawns jump. */
export function interpolate(previous: Frame, next: Frame, alpha: number): Player[] {
    const t = Math.min(Math.max(alpha, 0), 1);
    const before = new Map(previous.players.map((player) => [player.id, player]));

    return next.players.map((player) => {
        const from = before.get(player.id);
        if (!from || from.hp === 0 || Math.hypot(player.x - from.x, player.y - from.y) > TELEPORT) {
            return player;
        }
        const turn = Math.atan2(Math.sin(player.angle - from.angle), Math.cos(player.angle - from.angle));

        return {
            ...player,
            x: from.x + (player.x - from.x) * t,
            y: from.y + (player.y - from.y) * t,
            angle: from.angle + turn * t,
        };
    });
}
