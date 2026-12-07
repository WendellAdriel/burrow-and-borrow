import map from '../../protocol/map.json';

/** The servers' movement rules, which protocol/PROTOCOL.md shares with both of them. */
export const PLAYER_RADIUS = 20;
const PLAYER_SPEED = 260;
const SPEED_BOOST = 1.4;

/** How much of the remaining error each server frame takes away, so corrections glide instead of jump. */
const CORRECTION = 0.25;
/** Off by more than this, such as after a respawn, the prediction jumps to the server's position. */
const SNAP = 150;
/** A longer gap, such as a hidden tab, moves at most this long, and the next frame corrects the rest. */
const MAX_STEP_MS = 100;
/** How far back the history of predicted positions reaches. */
const HISTORY_MS = 2000;

/** Moves a circle out of every obstacle and keeps it inside the arena, as the servers' `push` does. */
export function push(x: number, y: number, radius: number): [number, number] {
    for (const o of map.obstacles) {
        if (o.kind === 'circle') {
            let dx = x - o.x;
            const dy = y - o.y;
            let d = Math.hypot(dx, dy);
            const gap = (o.r ?? 0) + radius;
            if (d < gap) {
                if (d === 0) {
                    dx = d = 1;
                }
                x = o.x + (dx / d) * gap;
                y = o.y + (dy / d) * gap;
            }
            continue;
        }

        const w = o.w ?? 0;
        const h = o.h ?? 0;
        const cx = Math.min(Math.max(x, o.x), o.x + w);
        const cy = Math.min(Math.max(y, o.y), o.y + h);
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d >= radius) {
            continue;
        }
        if (d > 0) {
            x = cx + (dx / d) * radius;
            y = cy + (dy / d) * radius;
            continue;
        }

        // The center is inside the rectangle: leave by the nearest side.
        const left = x - o.x;
        const right = o.x + w - x;
        const top = y - o.y;
        const bottom = o.y + h - y;
        const nearest = Math.min(left, right, top, bottom);
        if (nearest === left) {
            x = o.x - radius;
        } else if (nearest === right) {
            x = o.x + w + radius;
        } else if (nearest === top) {
            y = o.y - radius;
        } else {
            y = o.y + h + radius;
        }
    }

    return [Math.min(Math.max(x, radius), map.width - radius), Math.min(Math.max(y, radius), map.height - radius)];
}

interface Sample {
    at: number;
    x: number;
    y: number;
}

/**
 * Where the receiving player is now, moved by their own input at once instead of a round trip later.
 * The server's frames show where the player was one round trip ago, so each one is compared with
 * the prediction from back then, and part of the difference is applied to the prediction now.
 */
export class Prediction {
    x = 0;
    y = 0;
    private history: Sample[] = [];
    private at = 0;

    get started(): boolean {
        return this.history.length > 0;
    }

    /** Starts over from the server's position. */
    reset(x: number, y: number, now: number): void {
        this.x = x;
        this.y = y;
        this.at = now;
        this.history = [{ at: now, x, y }];
    }

    /** Walks from the last call to `now` the way the servers walk: `power` 0..255 toward `angle`. */
    advance(now: number, angle: number, power: number, boosted: boolean): void {
        const dt = Math.min(now - this.at, MAX_STEP_MS) / 1000;
        this.at = now;
        if (power > 0 && dt > 0) {
            const speed = ((PLAYER_SPEED * power) / 255) * (boosted ? SPEED_BOOST : 1);
            [this.x, this.y] = push(
                this.x + Math.cos(angle) * speed * dt,
                this.y + Math.sin(angle) * speed * dt,
                PLAYER_RADIUS,
            );
        }
        this.history.push({ at: now, x: this.x, y: this.y });
        while (this.history.length > 2 && this.history[0].at < now - HISTORY_MS) {
            this.history.shift();
        }
    }

    /** Corrects the prediction with the server's position from a frame received at `receivedAt`,
     * which shows the player as they were `lag` milliseconds earlier on this side. */
    correct(x: number, y: number, receivedAt: number, lag: number): void {
        if (!this.started) {
            this.reset(x, y, receivedAt);
            return;
        }
        const then = this.sampleAt(receivedAt - lag);
        const ex = x - then.x;
        const ey = y - then.y;
        if (Math.hypot(ex, ey) > SNAP) {
            this.reset(x, y, receivedAt);
            return;
        }
        // The history moves too, so the next frame measures only the error that is left.
        const sx = ex * CORRECTION;
        const sy = ey * CORRECTION;
        this.x += sx;
        this.y += sy;
        for (const sample of this.history) {
            sample.x += sx;
            sample.y += sy;
        }
    }

    /** The predicted position at `at`, between the two samples around it. */
    private sampleAt(at: number): { x: number; y: number } {
        const history = this.history;
        if (at <= history[0].at) {
            return history[0];
        }
        for (let i = history.length - 1; i > 0; i--) {
            const before = history[i - 1];
            const after = history[i];
            if (before.at <= at) {
                const t = after.at === before.at ? 1 : Math.min((at - before.at) / (after.at - before.at), 1);

                return { x: before.x + (after.x - before.x) * t, y: before.y + (after.y - before.y) * t };
            }
        }

        return history[history.length - 1];
    }
}

/** Round trips from the last few pings. The median ignores one slow sample. */
export function lagFrom(samples: readonly number[]): number | null {
    if (samples.length === 0) {
        return null;
    }
    const sorted = [...samples].sort((a, b) => a - b);

    return sorted[Math.floor(sorted.length / 2)];
}
