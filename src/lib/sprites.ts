import type { Faction } from './protocol';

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
        { name: 'gold', shift: 32 },
        { name: 'green', shift: 85 },
    ],
};

/** The hue of each mascot's body, the only part a coat recolors. */
const BODY_HUE: Record<Faction, number> = { gopherz: 195, crustaceanz: 18 };

/** Every player keeps one coat for as long as they keep their ID. */
export function coatOf(id: number, faction: Faction): number {
    return (id & 0x7fffffff) % COATS[faction].length;
}

/**
 * Turns the hue of strongly colored pixels near `base` by `shift` degrees, in place. Eyes, teeth,
 * outlines, the muzzle and the belly are white, near black or pale, so only the body changes color.
 */
export function shiftHue(pixels: Uint8ClampedArray, base: number, shift: number): void {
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
        [pixels[i], pixels[i + 1], pixels[i + 2]] = hsv((hue + shift + 360) % 360, range / max, max);
    }
}

function hsv(hue: number, saturation: number, value: number): [number, number, number] {
    const channel = (n: number) => {
        const k = (n + hue / 60) % 6;

        return Math.round(255 * (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))));
    };

    return [channel(5), channel(3), channel(1)];
}

export interface Sprites {
    /** Each faction's mascot in every coat, in the order of COATS. */
    bodies: Record<Faction, (HTMLImageElement | HTMLCanvasElement)[]>;
    blaster: HTMLImageElement;
    tree: HTMLImageElement;
    rock: HTMLImageElement;
    log: HTMLImageElement;
    grass: HTMLImageElement;
}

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

async function load(): Promise<Sprites> {
    const [gopher, crab, blaster, tree, rock, log, grass] = await Promise.all(
        ['gopher', 'crab', 'blaster', 'tree', 'rock', 'log', 'grass'].map((name) => image(`/sprites/${name}.webp`)),
    );

    return {
        bodies: { gopherz: coats(gopher, 'gopherz'), crustaceanz: coats(crab, 'crustaceanz') },
        blaster,
        tree,
        rock,
        log,
        grass,
    };
}

/** Paints the mascot once per coat up front, so drawing a player is a plain image copy. */
function coats(body: HTMLImageElement, faction: Faction): (HTMLImageElement | HTMLCanvasElement)[] {
    return COATS[faction].map(({ shift }) => {
        if (shift === 0) {
            return body;
        }
        const canvas = document.createElement('canvas');
        canvas.width = body.naturalWidth;
        canvas.height = body.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(body, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        shiftHue(pixels.data, BODY_HUE[faction], shift);
        ctx.putImageData(pixels, 0, 0);

        return canvas;
    });
}

function image(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Could not load ${src}.`));
        img.src = src;
    });
}
