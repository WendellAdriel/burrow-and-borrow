import desert from '../../protocol/maps/desert.json';
import forest from '../../protocol/maps/forest.json';
import ruins from '../../protocol/maps/ruins.json';
import snow from '../../protocol/maps/snow.json';
import swamp from '../../protocol/maps/swamp.json';

export const ARENAS = ['forest', 'desert', 'snow', 'swamp', 'ruins'] as const;
export type Arena = (typeof ARENAS)[number];

/** Each arena's name on screen. */
export const ARENA_NAMES: Record<Arena, string> = {
    forest: 'Forest',
    desert: 'Desert',
    snow: 'Snow',
    swamp: 'Swamp',
    ruins: 'Ruins',
};

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** One map from protocol/maps. Obstacles are circles (x, y, r) or rectangles (x, y, w, h). */
export interface ArenaMap {
    arena: string;
    width: number;
    height: number;
    spawns: { gopherz: Rect; crustaceanz: Rect };
    obstacles: { kind: string; x: number; y: number; r?: number; w?: number; h?: number }[];
    powerUps: { id: number; kind: string; x: number; y: number }[];
    zones: ({ kind: string } & Rect)[];
    airdrops: { x: number; y: number }[];
    fog: boolean;
    sandstorm: boolean;
}

export const MAPS: Record<Arena, ArenaMap> = { forest, desert, snow, swamp, ruins };

/** Every map is the same size, so the camera and the minimap never depend on the arena. */
export const MAP_SIZE = { width: forest.width, height: forest.height };

/** The arena of a battle, from its start in Unix seconds: one per UTC hour, in turn. */
export function arenaFor(battle: number): Arena {
    const hour = Math.floor(battle / 3600);
    return ARENAS[((hour % ARENAS.length) + ARENAS.length) % ARENAS.length];
}
