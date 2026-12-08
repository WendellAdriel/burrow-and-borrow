import { MAPS, type Arena, type ArenaMap } from './arenas';
import { CLASS_INFO, classOf } from './classes';
import {
    FLAG,
    POWER_UP_KINDS,
    factionOf,
    tagOf,
    type Bullet,
    type Faction,
    type PowerUp,
    type PowerUpKind,
    type Troop,
} from './protocol';
import { coatOf, sprites, type Hero, type Scenery, type Sprites } from './sprites';

export const COLORS = {
    gopherz: '#22d3ee',
    crustaceanz: '#fb923c',
    background: '#0b1020',
    obstacle: '#334155',
    airdrop: '#fde047',
    ace: '#fbbf24',
    veteran: '#cbd5e1',
};

const TROOP_RADIUS = 20;
const BULLET_RADIUS = 4;
const POWER_UP_RADIUS = 15;
/** Power-up IDs from here up are airdrop crates. */
const AIRDROP_ID = 254;

/** Each power-up's color and the symbol drawn on it. */
export const POWER_UPS: Record<PowerUpKind, { color: string; glyph: string }> = {
    speed: { color: '#facc15', glyph: '»' },
    rapid: { color: '#f472b6', glyph: '✦' },
    medkit: { color: '#4ade80', glyph: '+' },
    damage: { color: '#f87171', glyph: '×2' },
    ricochet: { color: '#a78bfa', glyph: '↯' },
    overshield: { color: '#60a5fa', glyph: '◈' },
    rally: { color: '#fb923c', glyph: '⚑' },
};
/** World units one ground tile covers. */
const GROUND_TILE = 320;

/**
 * How each arena looks. Round obstacles at least `split` in radius wear the `big` art and smaller
 * ones the `small` art. When `canopy` is set, the big ones are trees drawn over the troops, and the
 * same art rings the field.
 */
interface Theme {
    ground: Scenery;
    big: Scenery;
    small: Scenery;
    wall: Scenery;
    split: number;
    canopy: boolean;
    /** The color past the field and behind the ground while it loads, and the minimap's field. */
    backdrop: string;
    minimap: string;
}

const THEMES: Record<Arena, Theme> = {
    forest: {
        ground: 'grass',
        big: 'tree',
        small: 'rock',
        wall: 'log',
        split: 100,
        canopy: true,
        backdrop: '#13261a',
        minimap: '#2f5d22',
    },
    desert: {
        ground: 'sand',
        big: 'mesa',
        small: 'cactus',
        wall: 'log',
        split: 60,
        canopy: false,
        backdrop: '#5c4220',
        minimap: '#b98f3e',
    },
    snow: {
        ground: 'snow',
        big: 'pine',
        small: 'snowrock',
        wall: 'log',
        split: 100,
        canopy: true,
        backdrop: '#1d2b33',
        minimap: '#a9bcc8',
    },
    swamp: {
        ground: 'mud',
        big: 'willow',
        small: 'rock',
        wall: 'swamplog',
        split: 100,
        canopy: true,
        backdrop: '#142016',
        minimap: '#34482a',
    },
    ruins: {
        ground: 'cobble',
        big: 'pillar',
        small: 'pillar',
        wall: 'wall',
        split: 100,
        canopy: false,
        backdrop: '#26261f',
        minimap: '#5f6152',
    },
};

/** The arena's map and theme, for the minimap too. */
export function arenaLook(arena: Arena): { map: ArenaMap; theme: Theme } {
    return { map: MAPS[arena], theme: THEMES[arena] };
}

/** How big each mascot is drawn, in world units; a bit larger than its hitbox so it reads well. */
const BODY_SIZE: Record<Faction, number> = { gopherz: 54, crustaceanz: 68 };
const BLASTER_WIDTH = 36;
const HERO_ICONS: Record<Hero, string> = { ace: '★', veteran: '🎖' };

export interface Scene {
    troops: Troop[];
    bullets: Bullet[];
    powerUps: PowerUp[];
    arena: Arena;
    /** The desert's sandstorm blows. */
    sandstorm: boolean;
    /** The IDs of the Ace and the Veteran, 0 for none. */
    ace: number;
    veteran: number;
    /** The world point at the center of the screen. */
    camera: { x: number; y: number };
    /** Milliseconds, for blinking and pulsing. */
    now: number;
}

interface View {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** CSS pixels per arena unit: about 900 units across the screen's short side, so phones and desktops see a fair share. */
export function zoom(width: number, height: number): number {
    return Math.min(Math.max(Math.min(width, height) / 900, 0.35), 1.2);
}

/** Sizes the canvas backing store for the device, capped at 2× so big screens stay cheap. */
export function fit(canvas: HTMLCanvasElement): { width: number; height: number; dpr: number } {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
    }

    return { width, height, dpr };
}

/** Props around the edge of the field, so the arena sits in a clearing. Fixed, so every viewer
 * sees the same edge. */
function borderProps(map: ArenaMap): Prop[] {
    const props: Prop[] = [];
    const step = 170;
    const add = (x: number, y: number) => props.push({ x, y, r: 95 + ((props.length * 37) % 45) });
    // Every other prop in a row stands further back, so the edge looks ragged on all four sides.
    for (let i = 0, x = -80; x <= map.width + 80; i++, x += step) {
        add(x, -90 - (i % 2) * 40);
        add(x + step / 2, map.height + 90 + ((i + 1) % 2) * 40);
    }
    for (let i = 0, y = 60; y <= map.height - 60; i++, y += step) {
        add(-90 - (i % 2) * 40, y);
        add(map.width + 90 + ((i + 1) % 2) * 40, y + step / 2);
    }

    return props;
}

/** World units one cached square of scenery covers. */
const CHUNK = 512;
/** The scenery reaches past the field to the outer edge of the border. Every map is the same size. */
const SCENERY = {
    left: -320,
    top: -320,
    columns: Math.ceil((MAPS.forest.width + 640) / CHUNK),
    rows: Math.ceil((MAPS.forest.height + 640) / CHUNK),
};

type Layer = 'ground' | 'canopy';
type Prop = { x: number; y: number; r: number };

/** What the canopy layer draws: the big round obstacles of a canopy arena, drawn a bit larger
 * than their hitbox, and the props around the field. */
const overheads = new Map<Arena, Prop[]>();
function overhead(arena: Arena): Prop[] {
    let props = overheads.get(arena);
    if (!props) {
        const { map, theme } = arenaLook(arena);
        const inside = theme.canopy
            ? map.obstacles
                  .filter((obstacle) => obstacle.kind === 'circle' && (obstacle.r ?? 0) >= theme.split)
                  .map((obstacle) => ({ x: obstacle.x, y: obstacle.y, r: (obstacle.r ?? 0) * 1.3 }))
            : [];
        props = [...inside, ...borderProps(map)];
        overheads.set(arena, props);
    }

    return props;
}

/**
 * The scenery never changes, so it is painted once into squares at the screen's resolution and
 * each frame copies the visible ones. Repainting the grass and the trees every frame cost more
 * than half of each frame. Squares with no trees in the canopy layer are null.
 */
const chunks = new Map<string, HTMLCanvasElement | null>();
let chunkPixels = 0;
let chunkArena: Arena | null = null;

export function draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, scene: Scene): void {
    const { width, height, dpr } = fit(canvas);
    const scale = zoom(width, height);
    const { x: cameraX, y: cameraY } = scene.camera;
    const art = sprites();
    const pixels = dpr * scale;
    const camera = { x: dpr * (width / 2) - cameraX * pixels, y: dpr * (height / 2) - cameraY * pixels };

    const { map, theme } = arenaLook(scene.arena);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = art ? theme.backdrop : COLORS.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const screen = {
        left: cameraX - width / 2 / scale,
        right: cameraX + width / 2 / scale,
        top: cameraY - height / 2 / scale,
        bottom: cameraY + height / 2 / scale,
    };
    if (art) {
        drawScenery(ctx, art, scene.arena, 'ground', screen, pixels, camera);
    }

    ctx.setTransform(pixels, 0, 0, pixels, camera.x, camera.y);
    // The margin covers a troop's tag label, which keeps its screen size at any zoom.
    const margin = 60 + 150 / scale;
    const visible = (x: number, y: number) =>
        x > screen.left - margin && x < screen.right + margin && y > screen.top - margin && y < screen.bottom + margin;

    if (!art) {
        drawPlainArena(ctx, map);
    }
    for (const powerUp of scene.powerUps) {
        if (visible(powerUp.x, powerUp.y)) {
            drawPowerUp(ctx, powerUp, scene.now);
        }
    }
    for (const troop of scene.troops) {
        if (troop.hp > 0 && visible(troop.x, troop.y)) {
            const hero = troop.id === scene.ace ? 'ace' : troop.id === scene.veteran ? 'veteran' : null;
            drawTroop(ctx, art, troop, hero, scale, scene.now);
        }
    }
    for (const bullet of scene.bullets) {
        if (visible(bullet.x, bullet.y)) {
            drawBullet(ctx, bullet);
        }
    }
    // Canopies go over troops and bullets, so trees hide what walks under their edge.
    if (art) {
        drawScenery(ctx, art, scene.arena, 'canopy', screen, pixels, camera);
        ctx.setTransform(pixels, 0, 0, pixels, camera.x, camera.y);
    }
    drawWeather(ctx, canvas, map.fog, scene.sandstorm, scene.now);
}

/** Fog hangs over the swamp, and a sandstorm sweeps the desert while it blows. Viewers still see
 * everything; only the bots see less. */
function drawWeather(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    fog: boolean,
    storm: boolean,
    now: number,
) {
    if (!fog && !storm) {
        return;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const { width, height } = canvas;
    const haze = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.2,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.75,
    );
    if (fog) {
        haze.addColorStop(0, 'rgba(214, 226, 214, 0.2)');
        haze.addColorStop(1, 'rgba(214, 226, 214, 0.62)');
    } else {
        // Pale dust, so the storm reads against the sand.
        const gust = 0.08 * Math.sin(now / 700);
        haze.addColorStop(0, `rgba(250, 236, 208, ${0.3 + gust})`);
        haze.addColorStop(1, `rgba(236, 214, 176, ${0.72 + gust})`);
    }
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, width, height);
    if (storm) {
        // Streaks of sand blowing across the screen.
        ctx.strokeStyle = 'rgba(255, 246, 228, 0.6)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 70; i++) {
            const y = (i * 97.3) % height;
            const x = ((((now / 2 + i * 263) % (width + 200)) + width + 200) % (width + 200)) - 100;
            ctx.moveTo(x, y);
            ctx.lineTo(x + 90, y + 9);
        }
        ctx.stroke();
    }
    ctx.restore();
}

/** Copies the layer's squares on screen pixel for pixel, then paints at most one missing square
 * around the screen, so walking into a new area finds it ready. */
function drawScenery(
    ctx: CanvasRenderingContext2D,
    art: Sprites,
    arena: Arena,
    layer: Layer,
    screen: View,
    pixels: number,
    camera: { x: number; y: number },
) {
    if (pixels !== chunkPixels || arena !== chunkArena) {
        chunks.clear();
        chunkPixels = pixels;
        chunkArena = arena;
    }
    const column = (x: number) => Math.floor((x - SCENERY.left) / CHUNK);
    const row = (y: number) => Math.floor((y - SCENERY.top) / CHUNK);
    const columns = [Math.max(column(screen.left), 0), Math.min(column(screen.right), SCENERY.columns - 1)];
    const rows = [Math.max(row(screen.top), 0), Math.min(row(screen.bottom), SCENERY.rows - 1)];

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let j = rows[0]; j <= rows[1]; j++) {
        for (let i = columns[0]; i <= columns[1]; i++) {
            const key = `${layer}:${i}:${j}`;
            let chunk = chunks.get(key);
            if (chunk === undefined) {
                chunk = paintChunk(art, arena, layer, i, j, pixels);
                chunks.set(key, chunk);
            }
            if (chunk) {
                ctx.drawImage(
                    chunk,
                    Math.round(camera.x + (SCENERY.left + i * CHUNK) * pixels),
                    Math.round(camera.y + (SCENERY.top + j * CHUNK) * pixels),
                );
            }
        }
    }

    // Keeps one square of room around the screen and forgets the rest, so memory stays bounded.
    const near = (i: number, j: number) =>
        i >= columns[0] - 1 && i <= columns[1] + 1 && j >= rows[0] - 1 && j <= rows[1] + 1;
    for (const key of chunks.keys()) {
        const [kind, i, j] = key.split(':');
        if (kind === layer && !near(Number(i), Number(j))) {
            chunks.delete(key);
        }
    }
    for (let j = Math.max(rows[0] - 1, 0); j <= Math.min(rows[1] + 1, SCENERY.rows - 1); j++) {
        for (let i = Math.max(columns[0] - 1, 0); i <= Math.min(columns[1] + 1, SCENERY.columns - 1); i++) {
            if (!chunks.has(`${layer}:${i}:${j}`)) {
                chunks.set(`${layer}:${i}:${j}`, paintChunk(art, arena, layer, i, j, pixels));
                return;
            }
        }
    }
}

/** Paints one square of a scenery layer at `pixels` per world unit. Its pixel size rounds up, so
 * neighbouring squares overlap by at most a pixel and never leave a seam. */
function paintChunk(
    art: Sprites,
    arena: Arena,
    layer: Layer,
    i: number,
    j: number,
    pixels: number,
): HTMLCanvasElement | null {
    const left = SCENERY.left + i * CHUNK;
    const top = SCENERY.top + j * CHUNK;
    const touches = (x: number, y: number, r: number) =>
        x + r > left && x - r < left + CHUNK && y + r > top && y - r < top + CHUNK;
    const trees = overhead(arena).filter((tree) => touches(tree.x, tree.y, tree.r * 1.2));
    if (layer === 'canopy' && trees.length === 0) {
        return null;
    }

    const chunk = document.createElement('canvas');
    chunk.width = chunk.height = Math.ceil(CHUNK * pixels);
    const ctx = chunk.getContext('2d')!;
    ctx.setTransform(pixels, 0, 0, pixels, -left * pixels, -top * pixels);
    if (layer === 'ground') {
        paintGround(ctx, art, arena);
    } else {
        const big = art.scenery[THEMES[arena].big];
        for (const tree of trees) {
            shadow(ctx, tree.x + tree.r * 0.18, tree.y + tree.r * 0.22, tree.r * 0.95, tree.r * 0.85);
            ctx.drawImage(big, tree.x - tree.r, tree.y - tree.r, tree.r * 2, tree.r * 2);
        }
    }

    return chunk;
}

/** The field, its terrain and spawn zones, and the obstacles troops walk around but under no
 * canopy. */
function paintGround(ctx: CanvasRenderingContext2D, art: Sprites, arena: Arena) {
    const { map, theme } = arenaLook(arena);
    const tile = art.scenery[theme.ground];
    const ground = ctx.createPattern(tile, 'repeat');
    ground?.setTransform(new DOMMatrix().scale(GROUND_TILE / tile.naturalWidth));
    ctx.fillStyle = ground ?? theme.minimap;
    ctx.fillRect(0, 0, map.width, map.height);

    for (const zone of map.zones) {
        drawZone(ctx, zone);
    }
    for (const [faction, zone] of Object.entries(map.spawns)) {
        ctx.fillStyle = faction === 'gopherz' ? 'rgba(34, 211, 238, 0.16)' : 'rgba(251, 146, 60, 0.16)';
        ctx.beginPath();
        ctx.roundRect(zone.x, zone.y, zone.w, zone.h, 40);
        ctx.fill();
    }

    // A dark edge where the field ends.
    ctx.strokeStyle = 'rgba(10, 20, 12, 0.45)';
    ctx.lineWidth = 14;
    ctx.strokeRect(0, 0, map.width, map.height);

    for (const obstacle of map.obstacles) {
        if (obstacle.kind === 'circle') {
            const r = obstacle.r ?? 0;
            const big = r >= theme.split;
            if (big && theme.canopy) {
                continue;
            }
            shadow(ctx, obstacle.x + r * 0.15, obstacle.y + r * 0.2, r, r * 0.9);
            const prop = art.scenery[big ? theme.big : theme.small];
            ctx.drawImage(prop, obstacle.x - r * 1.08, obstacle.y - r * 1.08, r * 2.16, r * 2.16);
        } else {
            const w = obstacle.w ?? 0;
            const h = obstacle.h ?? 0;
            drawLog(ctx, art.scenery[theme.wall], obstacle.x + w / 2, obstacle.y + h / 2, w, h);
        }
    }
}

/** Ice is a pale sheet with a few glints, water a dark pool with ripples. */
function drawZone(ctx: CanvasRenderingContext2D, zone: { kind: string; x: number; y: number; w: number; h: number }) {
    const ice = zone.kind === 'ice';
    ctx.fillStyle = ice ? 'rgba(186, 230, 253, 0.72)' : 'rgba(22, 78, 72, 0.78)';
    ctx.strokeStyle = ice ? 'rgba(240, 249, 255, 0.9)' : 'rgba(94, 160, 140, 0.7)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(zone.x, zone.y, zone.w, zone.h, 60);
    ctx.fill();
    ctx.stroke();
    // Marks placed from the zone's own corner, so every viewer sees the same ones.
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 1; i < 6; i++) {
        const x = zone.x + ((i * 0.37) % 1) * zone.w * 0.8 + zone.w * 0.1;
        const y = zone.y + ((i * 0.61) % 1) * zone.h * 0.8 + zone.h * 0.1;
        if (ice) {
            ctx.moveTo(x - 30, y + 12);
            ctx.lineTo(x + 30, y - 12);
        } else {
            ctx.moveTo(x + 26, y);
            ctx.ellipse(x, y, 26, 12, 0, 0, Math.PI * 2);
        }
    }
    ctx.stroke();
}

/** Plain shapes on a dark field, while the art loads or if it fails to. */
function drawPlainArena(ctx: CanvasRenderingContext2D, map: ArenaMap) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, map.width, map.height);
    ctx.fillStyle = COLORS.obstacle;
    for (const obstacle of map.obstacles) {
        ctx.beginPath();
        if (obstacle.kind === 'circle') {
            ctx.arc(obstacle.x, obstacle.y, obstacle.r ?? 0, 0, Math.PI * 2);
        } else {
            ctx.roundRect(obstacle.x, obstacle.y, obstacle.w ?? 0, obstacle.h ?? 0, 8);
        }
        ctx.fill();
    }
}

/** A log or wall lying along the wall's long side, a little thicker than the wall so its bark covers the edges. */
function drawLog(ctx: CanvasRenderingContext2D, log: HTMLImageElement, x: number, y: number, w: number, h: number) {
    const vertical = h > w;
    const length = Math.max(w, h) * 1.04;
    const thickness = Math.min(w, h) * 1.25;
    ctx.save();
    ctx.translate(x, y);
    if (vertical) {
        ctx.rotate(Math.PI / 2);
    }
    shadow(ctx, thickness * 0.15, thickness * 0.3, length / 2, thickness / 2);
    ctx.drawImage(log, -length / 2, -thickness / 2, length, thickness);
    ctx.restore();
}

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
}

function drawBullet(ctx: CanvasRenderingContext2D, bullet: Bullet) {
    const color = bullet.faction === 1 ? COLORS.crustaceanz : COLORS.gopherz;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, BULLET_RADIUS * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, BULLET_RADIUS * 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, BULLET_RADIUS * 0.6, 0, Math.PI * 2);
    ctx.fill();
}

/** A spot's power-up is a glowing disc; an airdrop is a wooden crate with the power-up's color. */
function drawPowerUp(ctx: CanvasRenderingContext2D, powerUp: PowerUp, now: number) {
    // An unknown kind from a newer server still shows, as a plain white disc.
    const { color, glyph } = POWER_UPS[POWER_UP_KINDS[powerUp.kind - 1]] ?? { color: '#ffffff', glyph: '?' };
    const crate = powerUp.id >= AIRDROP_ID;
    const size = crate ? POWER_UP_RADIUS * 1.6 : POWER_UP_RADIUS;
    const pulse = 1 + Math.sin(now / 200 + powerUp.id) * 0.12;
    const { x, y } = powerUp;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(x, y, size * 1.8 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    if (crate) {
        ctx.fillStyle = '#92400e';
        ctx.rect(x - size, y - size, size * 2, size * 2);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - size, y - size);
        ctx.lineTo(x + size, y + size);
        ctx.moveTo(x + size, y - size);
        ctx.lineTo(x - size, y + size);
        ctx.strokeStyle = 'rgba(69, 26, 3, 0.7)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = color;
    } else {
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = COLORS.background;
    }
    ctx.font = `bold ${glyph.length > 1 ? 13 : 18}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (crate) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.background;
        ctx.strokeText(glyph, x, y + 1);
    }
    ctx.fillText(glyph, x, y + 1);
}

function drawTroop(
    ctx: CanvasRenderingContext2D,
    art: Sprites | null,
    troop: Troop,
    hero: Hero | null,
    scale: number,
    now: number,
) {
    const faction = factionOf(troop.id);
    const color = faction === 'crustaceanz' ? COLORS.crustaceanz : COLORS.gopherz;
    const { x, y, angle } = troop;
    const troopClass = classOf(troop.class);
    const { radius, hp: maxHp } = CLASS_INFO[troopClass];
    // Art is drawn to the grunt's size and scaled by the class's radius.
    const grow = radius / TROOP_RADIUS;
    const bodySize = BODY_SIZE[faction] * grow;

    // Spawn protection blinks the troop.
    const blink = (troop.flags & FLAG.protected) !== 0 && Math.floor(now / 150) % 2 === 0;
    ctx.globalAlpha = blink ? 0.45 : 1;

    if (art) {
        shadow(ctx, x, y + radius * 0.95, radius * 1.05, radius * 0.4);
        const body = hero
            ? art.heroes[faction][troopClass][hero]
            : art.bodies[faction][troopClass][coatOf(troop.id, faction)];
        // Aiming up, the blaster is held behind the body; otherwise in front of it.
        const behind = Math.sin(angle) < -0.35;
        if (behind) {
            drawBlaster(ctx, art.blaster, x, y, angle, grow);
        }
        const { width, height } = body;
        const fitTo = bodySize / Math.max(width, height);
        ctx.drawImage(body, x - (width * fitTo) / 2, y - (height * fitTo) / 2, width * fitTo, height * fitTo);
        if (!behind) {
            drawBlaster(ctx, art.blaster, x, y, angle, grow);
        }
    } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(angle) * (radius + 12), y + Math.sin(angle) * (radius + 12));
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;

    // A damage boost glows red under the troop, and an overshield rings it in blue.
    if ((troop.flags & FLAG.damage) !== 0) {
        ctx.fillStyle = 'rgba(248, 113, 113, 0.3)';
        ctx.beginPath();
        ctx.arc(x, y, radius + 8 + Math.sin(now / 120) * 2, 0, Math.PI * 2);
        ctx.fill();
    }
    if ((troop.flags & FLAG.overshield) !== 0) {
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.9)';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(x, y, radius + 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    if ((troop.flags & FLAG.shield) !== 0) {
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.95)';
        ctx.fillStyle = 'rgba(196, 181, 253, 0.15)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, radius + 14 + Math.sin(now / 90) * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }

    const top = y - bodySize / 2;
    if (troop.hp < maxHp) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
        ctx.fillRect(x - 22, top - 12, 44, 6);
        ctx.fillStyle = troop.hp > maxHp * 0.4 ? '#4ade80' : '#f87171';
        ctx.fillRect(x - 22, top - 12, (44 * Math.min(troop.hp, maxHp)) / maxHp, 6);
    }

    // The Ace gets a star and the Veteran a medal before their tag, in the color of their coat.
    const tag = hero ? `${HERO_ICONS[hero]} ${tagOf(troop)}` : tagOf(troop);
    // Text stays the same size on screen whatever the zoom, outlined so it reads on grass.
    ctx.font = `600 ${Math.round(13 / scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineJoin = 'round';
    const labelY = top - (troop.hp < maxHp ? 16 : 4);
    ctx.strokeText(tag, x, labelY);
    ctx.fillStyle = hero ? COLORS[hero] : '#f8fafc';
    ctx.fillText(tag, x, labelY);
}

/** The blaster held at the aim angle, flipped when aiming left so its handle stays down. */
function drawBlaster(
    ctx: CanvasRenderingContext2D,
    blaster: HTMLImageElement,
    x: number,
    y: number,
    angle: number,
    grow: number,
) {
    const width = BLASTER_WIDTH * grow;
    const height = (blaster.naturalHeight / blaster.naturalWidth) * width;
    ctx.save();
    ctx.translate(x, y + 4);
    ctx.rotate(angle);
    if (Math.cos(angle) < 0) {
        ctx.scale(1, -1);
    }
    ctx.drawImage(blaster, TROOP_RADIUS * grow * 0.45, -height * 0.55, width, height);
    ctx.restore();
}
