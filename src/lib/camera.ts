import { MAP_SIZE as map } from './arenas';
import { MINIMAP_CELL, type Dot, type View } from './protocol';

/** The world point at the center of the screen. */
export interface Camera {
    x: number;
    y: number;
}

/** A width and height, in world units or in pixels. */
export interface Size {
    w: number;
    h: number;
}

/** How often the view may follow the camera, and how long a still view waits before it repeats:
 * Cloud closes a socket after 20 s with nothing sent. */
const VIEW_MIN_MS = 100;
const VIEW_REPEAT_MS = 10_000;

function clampAxis(value: number, seen: number, length: number): number {
    if (seen >= length) {
        return length / 2;
    }

    return Math.min(Math.max(value, seen / 2), length - seen / 2);
}

/** Keeps the screen on the map. A screen wider or taller than the map centers on it. */
export function clampCamera(camera: Camera, seen: Size): Camera {
    return { x: clampAxis(camera.x, seen.w, map.width), y: clampAxis(camera.y, seen.h, map.height) };
}

/** Drags the map with the pointer: `drag` is in screen pixels and `scale` in pixels per unit. */
export function pan(camera: Camera, drag: { dx: number; dy: number }, scale: number, seen: Size): Camera {
    return clampCamera({ x: camera.x - drag.dx / scale, y: camera.y - drag.dy / scale }, seen);
}

/** The map point under a spot on the minimap, which shows the whole map at `minimap`'s size. */
export function fromMinimap(spot: Camera, minimap: Size): Camera {
    return { x: (spot.x / minimap.w) * map.width, y: (spot.y / minimap.h) * map.height };
}

/** The part of the map on screen, as the `view` message sends it. */
export function viewOf(camera: Camera, seen: Size): View {
    return { x: camera.x - seen.w / 2, y: camera.y - seen.h / 2, w: seen.w, h: seen.h };
}

/** Whether to send `view` now, given the last one sent. */
export function viewDue(last: { view: View; at: number } | null, view: View, now: number): boolean {
    if (!last) {
        return true;
    }
    const elapsed = now - last.at;
    const moved = (['x', 'y', 'w', 'h'] as const).some((key) => Math.round(last.view[key]) !== Math.round(view[key]));

    return elapsed >= VIEW_REPEAT_MS || (moved && elapsed >= VIEW_MIN_MS);
}

/** World units in one square the busiest search counts troops in. */
const BUSY_SQUARE = 800;

/** The center of the square of the map with the most troops, or null with none on the map. */
export function busiest(troops: Dot[]): Camera | null {
    const counts = new Map<string, number>();
    let best: { key: string; count: number } | null = null;
    for (const troop of troops) {
        const key = `${Math.floor((troop.x * MINIMAP_CELL) / BUSY_SQUARE)}:${Math.floor((troop.y * MINIMAP_CELL) / BUSY_SQUARE)}`;
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        if (!best || count > best.count) {
            best = { key, count };
        }
    }
    if (!best) {
        return null;
    }
    const [column, row] = best.key.split(':').map(Number);

    return { x: (column + 0.5) * BUSY_SQUARE, y: (row + 0.5) * BUSY_SQUARE };
}
