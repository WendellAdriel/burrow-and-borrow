import { CLASSES, type Faction, type TroopClass } from './protocol';

/** The coats each faction's players wear, picked by player ID. The first is the mascot's own color. */
export const COATS: Record<Faction, { name: string; shift: number }[]> = {
    gopherz: [
        { name: 'cyan', shift: 0 },
        { name: 'blue', shift: 40 },
        { name: 'green', shift: -80 },
        { name: 'violet', shift: 85 },
        { name: 'pink', shift: 140 },
    ],
    crustaceanz: [
        { name: 'orange', shift: 0 },
        { name: 'red', shift: -18 },
        { name: 'purple', shift: -75 },
        { name: 'pink', shift: -45 },
        { name: 'green', shift: 85 },
    ],
};

/** The hue of each mascot's body, the only part a coat recolors. */
const BODY_HUE: Record<Faction, number> = { gopherz: 195, crustaceanz: 18 };

/** The Ace wears gold and the Veteran silver, colors no regular coat uses. */
const GOLD_HUE = 54;
const HERO_COATS = {
    ace: (faction: Faction) => ({ shift: GOLD_HUE - BODY_HUE[faction], saturation: 1 }),
    veteran: () => ({ shift: 0, saturation: 0.08 }),
};
export type Hero = keyof typeof HERO_COATS;

/** Every player keeps one coat for as long as they keep their ID. */
export function coatOf(id: number, faction: Faction): number {
    return (id & 0x7fffffff) % COATS[faction].length;
}

/**
 * Turns the hue of strongly colored pixels near `base` by `shift` degrees and scales their
 * saturation, in place. Eyes, teeth, outlines, the muzzle and the belly are white, near black or
 * pale, so only the body changes color.
 */
export function shiftHue(pixels: Uint8ClampedArray, base: number, shift: number, saturation = 1): void {
    for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i] / 255;
        const g = pixels[i + 1] / 255;
        const b = pixels[i + 2] / 255;
        const max = Math.max(r, g, b);
        const range = max - Math.min(r, g, b);
        if (pixels[i + 3] === 0 || max < 0.25 || range / max < 0.5) {
            continue;
        }
        const hue =
            60 * (max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4);
        const distance = Math.abs(((hue - base + 540) % 360) - 180);
        if (distance > 40) {
            continue;
        }
        [pixels[i], pixels[i + 1], pixels[i + 2]] = hsv((hue + shift + 360) % 360, (range / max) * saturation, max);
    }
}

function hsv(hue: number, saturation: number, value: number): [number, number, number] {
    const channel = (n: number) => {
        const k = (n + hue / 60) % 6;

        return Math.round(255 * (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))));
    };

    return [channel(5), channel(3), channel(1)];
}

type Art = HTMLImageElement | HTMLCanvasElement;

export interface Sprites {
    /** Each faction's mascot of each class in every coat, in the order of COATS. */
    bodies: Record<Faction, Record<TroopClass, Art[]>>;
    heroes: Record<Faction, Record<TroopClass, Record<Hero, HTMLCanvasElement>>>;
    blaster: HTMLImageElement;
    /** The ground tiles and obstacle art of every arena, by file name. */
    scenery: Record<Scenery, HTMLImageElement>;
}

export const SCENERY_ART = [
    'grass',
    'tree',
    'rock',
    'log',
    'sand',
    'mesa',
    'cactus',
    'snow',
    'pine',
    'snowrock',
    'mud',
    'willow',
    'swamplog',
    'cobble',
    'pillar',
    'wall',
] as const;
export type Scenery = (typeof SCENERY_ART)[number];

let loaded: Sprites | null = null;
let loading = false;

/** The arena art, or null until it has loaded. The first call starts loading it. */
export function sprites(): Sprites | null {
    if (!loaded && !loading) {
        loading = true;
        load()
            .then((art) => (loaded = art))
            // Without the art the renderer keeps drawing plain shapes, so the game stays playable.
            .catch(() => {});
    }

    return loaded;
}

/** The file name of each faction's grunt. Other classes add their class, as in gopher-heavy. */
const MASCOT_FILE: Record<Faction, string> = { gopherz: 'gopher', crustaceanz: 'crab' };

async function load(): Promise<Sprites> {
    const [gopher, crab, blaster, ...scenery] = await Promise.all(
        ['gopher', 'crab', 'blaster', ...SCENERY_ART].map((name) => image(`/sprites/${name}.webp`)),
    );
    const grunts: Record<Faction, HTMLImageElement> = { gopherz: gopher, crustaceanz: crab };
    const bodies = {} as Sprites['bodies'];
    const heroArt = {} as Sprites['heroes'];
    // A class whose art fails to load fights in the grunt's art rather than as a plain shape.
    const classArt = await Promise.all(
        (['gopherz', 'crustaceanz'] as const).map((faction) =>
            Promise.all(
                CLASSES.map((troopClass) =>
                    troopClass === 'grunt'
                        ? grunts[faction]
                        : image(`/sprites/${MASCOT_FILE[faction]}-${troopClass}.webp`).catch(() => grunts[faction]),
                ),
            ).then((art) => [faction, art] as const),
        ),
    );
    for (const [faction, art] of classArt) {
        bodies[faction] = Object.fromEntries(CLASSES.map((c, i) => [c, coats(art[i], faction)])) as Record<
            TroopClass,
            Art[]
        >;
        heroArt[faction] = Object.fromEntries(CLASSES.map((c, i) => [c, heroes(art[i], faction)])) as Record<
            TroopClass,
            Record<Hero, HTMLCanvasElement>
        >;
    }

    return {
        bodies,
        heroes: heroArt,
        blaster,
        scenery: Object.fromEntries(SCENERY_ART.map((name, i) => [name, scenery[i]])) as Sprites['scenery'],
    };
}

/** Paints the mascot once per coat up front, so drawing a troop is a plain image copy. */
function coats(body: HTMLImageElement, faction: Faction): Art[] {
    return COATS[faction].map(({ shift }) => (shift === 0 ? body : recolor(body, faction, shift)));
}

function heroes(body: HTMLImageElement, faction: Faction): Record<Hero, HTMLCanvasElement> {
    const ace = HERO_COATS.ace(faction);
    const veteran = HERO_COATS.veteran();

    return {
        ace: recolor(body, faction, ace.shift, ace.saturation),
        veteran: recolor(body, faction, veteran.shift, veteran.saturation),
    };
}

function recolor(body: HTMLImageElement, faction: Faction, shift: number, saturation = 1): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = body.naturalWidth;
    canvas.height = body.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(body, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    shiftHue(pixels.data, BODY_HUE[faction], shift, saturation);
    ctx.putImageData(pixels, 0, 0);

    return canvas;
}

function image(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Could not load ${src}.`));
        img.src = src;
    });
}
