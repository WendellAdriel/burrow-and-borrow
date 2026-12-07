import type { Bullet } from './protocol';

/** How far a bullet flies in one 50 ms step at 900 units a second. */
const BULLET_STEP = 45;
/** A bullet first seen this far ahead of you, along its own direction, left your barrel. The
 * servers spawn it 20 units out and fly it one step before the frame. */
const BARREL = { near: 10, far: 20 + BULLET_STEP + 25, aside: 8 };
/** How far a bullet may be from where it should have flown to and still be the same bullet. */
const SAME_BULLET = 8;
/** How long your bullet takes to glide from where you are drawn onto the server's path. */
const SHIFT_MS = 250;

interface Shift {
    x: number;
    y: number;
    seenAt: number;
}

interface Tracked extends Shift {
    bullet: Bullet;
}

/**
 * Your predicted player is drawn ahead of where the server had you, so your bullets, which leave
 * the server's position, would start behind you. This finds your bullets in each frame and starts
 * them from where you are drawn, then glides them onto the server's path, which decides the hits.
 */
export class OwnShots {
    private tracked: Tracked[] = [];
    private shifts: (Shift | null)[] = [];

    /**
     * Reads a frame's bullets. `me` is your position in the frame, `offset` how far ahead of it you
     * are drawn, and `ticks` the steps since the last frame.
     */
    update(
        bullets: Bullet[],
        faction: number,
        me: { x: number; y: number },
        offset: { x: number; y: number },
        ticks: number,
        now: number,
    ): void {
        const tracked: Tracked[] = [];
        this.shifts = bullets.map((bullet) => {
            if (bullet.faction !== faction) {
                return null;
            }
            const carried = this.tracked.find(
                (old) => sameBullet(old.bullet, bullet, ticks) && now - old.seenAt < SHIFT_MS,
            );
            const shift = carried ?? (leftBarrel(bullet, me) ? { x: offset.x, y: offset.y, seenAt: now } : null);
            if (shift) {
                tracked.push({ ...shift, bullet });
            }

            return shift;
        });
        this.tracked = tracked;
    }

    /** Your bullets among `drawn`, which lists the last frame's bullets in order, moved by what is
     * left of their shift. */
    shift(drawn: Bullet[], now: number): Bullet[] {
        return drawn.map((bullet, i) => {
            const shift = this.shifts[i];
            const left = shift ? 1 - (now - shift.seenAt) / SHIFT_MS : 0;

            return left > 0 ? { ...bullet, x: bullet.x + shift!.x * left, y: bullet.y + shift!.y * left } : bullet;
        });
    }
}

function sameBullet(old: Bullet, bullet: Bullet, ticks: number): boolean {
    const turn = Math.atan2(Math.sin(bullet.angle - old.angle), Math.cos(bullet.angle - old.angle));
    const x = old.x + Math.cos(old.angle) * BULLET_STEP * ticks;
    const y = old.y + Math.sin(old.angle) * BULLET_STEP * ticks;

    return Math.abs(turn) < 0.01 && Math.hypot(bullet.x - x, bullet.y - y) < SAME_BULLET;
}

function leftBarrel(bullet: Bullet, me: { x: number; y: number }): boolean {
    const dx = bullet.x - me.x;
    const dy = bullet.y - me.y;
    const ahead = dx * Math.cos(bullet.angle) + dy * Math.sin(bullet.angle);
    const aside = Math.abs(-dx * Math.sin(bullet.angle) + dy * Math.cos(bullet.angle));

    return ahead >= BARREL.near && ahead <= BARREL.far && aside <= BARREL.aside;
}
