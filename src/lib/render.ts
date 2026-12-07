import map from '../../protocol/map.json';
import { FLAG, MAX_HP, factionOf, type Bullet, type Faction, type Player, type PowerUp } from './protocol';
import { coatOf, sprites, type Sprites } from './sprites';

export const COLORS = {
    gopherz: '#22d3ee',
    crustaceanz: '#fb923c',
    background: '#0b1020',
    forest: '#13261a',
    field: '#3f7a2c',
    obstacle: '#334155',
    speed: '#facc15',
    rapid: '#f472b6',
};

const PLAYER_RADIUS = 20;
const BULLET_RADIUS = 4;
const POWER_UP_RADIUS = 15;
/** World units one grass tile covers. */
const GRASS_TILE = 320;
/** Round obstacles at least this big are trees; smaller ones are rocks. */
const TREE_RADIUS = 100;

/** How big each mascot is drawn, in world units; a bit larger than its hitbox so it reads well. */
const BODY_SIZE: Record<Faction, number> = { gopherz: 54, crustaceanz: 68 };
const BLASTER_WIDTH = 36;

export interface Scene {
    players: Player[];
    bullets: Bullet[];
    powerUps: PowerUp[];
    /** The receiving player's ID; the camera follows them. */
    me: number;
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

/** Trees around the edge of the field, so the arena sits in a forest clearing. Fixed, so every player sees the same forest. */
const BORDER_TREES = (() => {
    const trees: { x: number; y: number; r: number }[] = [];
    const step = 170;
    const add = (x: number, y: number) => trees.push({ x, y, r: 95 + ((trees.length * 37) % 45) });
    // Every other tree in a row stands further back, so the edge looks ragged on all four sides.
    for (let i = 0, x = -80; x <= map.width + 80; i++, x += step) {
        add(x, -90 - (i % 2) * 40);
        add(x + step / 2, map.height + 90 + ((i + 1) % 2) * 40);
    }
    for (let i = 0, y = 60; y <= map.height - 60; i++, y += step) {
        add(-90 - (i % 2) * 40, y);
        add(map.width + 90 + ((i + 1) % 2) * 40, y + step / 2);
    }

    return trees;
})();

let grassPattern: { ctx: CanvasRenderingContext2D; pattern: CanvasPattern | null } | null = null;

export function draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, scene: Scene): void {
    const { width, height, dpr } = fit(canvas);
    const me = scene.players.find((player) => player.id === scene.me);
    const scale = zoom(width, height);
    const cameraX = me?.x ?? map.width / 2;
    const cameraY = me?.y ?? map.height / 2;
    const art = sprites();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = art ? COLORS.forest : COLORS.background;
    ctx.fillRect(0, 0, width, height);

    ctx.setTransform(
        dpr * scale,
        0,
        0,
        dpr * scale,
        dpr * (width / 2 - cameraX * scale),
        dpr * (height / 2 - cameraY * scale),
    );
    // The margin covers a player's name label, which keeps its screen size at any zoom.
    const margin = 60 + 150 / scale;
    const view = {
        left: cameraX - width / 2 / scale - margin,
        right: cameraX + width / 2 / scale + margin,
        top: cameraY - height / 2 / scale - margin,
        bottom: cameraY + height / 2 / scale + margin,
    };
    const visible = (x: number, y: number) => x > view.left && x < view.right && y > view.top && y < view.bottom;

    drawGround(ctx, art);
    for (const powerUp of scene.powerUps) {
        if (visible(powerUp.x, powerUp.y)) {
            drawPowerUp(ctx, powerUp, scene.now);
        }
    }
    for (const player of scene.players) {
        if (player !== me && player.hp > 0 && visible(player.x, player.y)) {
            drawPlayer(ctx, art, player, false, scale, scene.now);
        }
    }
    for (const bullet of scene.bullets) {
        if (visible(bullet.x, bullet.y)) {
            drawBullet(ctx, bullet);
        }
    }
    // Obstacles go over others and bullets, so tree canopies hide what walks under their edge. The
    // receiving player is drawn last, so they never lose sight of themselves.
    drawObstacles(ctx, art, view);
    if (me && me.hp > 0) {
        drawPlayer(ctx, art, me, true, scale, scene.now);
    }
}

function drawGround(ctx: CanvasRenderingContext2D, art: Sprites | null) {
    ctx.fillStyle = (art && grass(ctx, art)) || COLORS.field;
    ctx.fillRect(0, 0, map.width, map.height);

    for (const [faction, zone] of Object.entries(map.spawns)) {
        ctx.fillStyle = faction === 'gopherz' ? 'rgba(34, 211, 238, 0.16)' : 'rgba(251, 146, 60, 0.16)';
        ctx.beginPath();
        ctx.roundRect(zone.x, zone.y, zone.w, zone.h, 40);
        ctx.fill();
    }

    // A dark edge where the field meets the forest.
    ctx.strokeStyle = 'rgba(10, 20, 12, 0.45)';
    ctx.lineWidth = 14;
    ctx.lineJoin = 'miter';
    ctx.strokeRect(0, 0, map.width, map.height);
}

/** The grass tile as a pattern, made once per canvas. */
function grass(ctx: CanvasRenderingContext2D, art: Sprites): CanvasPattern | null {
    if (grassPattern?.ctx !== ctx) {
        const pattern = ctx.createPattern(art.grass, 'repeat');
        pattern?.setTransform(new DOMMatrix().scale(GRASS_TILE / art.grass.naturalWidth));
        grassPattern = { ctx, pattern };
    }

    return grassPattern.pattern;
}

function drawObstacles(ctx: CanvasRenderingContext2D, art: Sprites | null, view: View) {
    const near = (x: number, y: number, r: number) =>
        x + r > view.left && x - r < view.right && y + r > view.top && y - r < view.bottom;

    if (!art) {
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

        return;
    }

    for (const obstacle of map.obstacles) {
        if (obstacle.kind === 'circle') {
            const r = obstacle.r ?? 0;
            if (!near(obstacle.x, obstacle.y, r * 1.4)) {
                continue;
            }
            if (r >= TREE_RADIUS) {
                drawTree(ctx, art, obstacle.x, obstacle.y, r * 1.3);
            } else {
                shadow(ctx, obstacle.x + r * 0.15, obstacle.y + r * 0.2, r, r * 0.9);
                ctx.drawImage(art.rock, obstacle.x - r * 1.08, obstacle.y - r * 1.08, r * 2.16, r * 2.16);
            }
        } else {
            const w = obstacle.w ?? 0;
            const h = obstacle.h ?? 0;
            const x = obstacle.x + w / 2;
            const y = obstacle.y + h / 2;
            if (!near(x, y, Math.max(w, h))) {
                continue;
            }
            drawLog(ctx, art.log, x, y, w, h);
        }
    }

    for (const tree of BORDER_TREES) {
        if (near(tree.x, tree.y, tree.r)) {
            drawTree(ctx, art, tree.x, tree.y, tree.r);
        }
    }
}

function drawTree(ctx: CanvasRenderingContext2D, art: Sprites, x: number, y: number, r: number) {
    shadow(ctx, x + r * 0.18, y + r * 0.22, r * 0.95, r * 0.85);
    ctx.drawImage(art.tree, x - r, y - r, r * 2, r * 2);
}

/** A log lying along the wall's long side, a little thicker than the wall so its bark covers the edges. */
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

function drawPowerUp(ctx: CanvasRenderingContext2D, powerUp: PowerUp, now: number) {
    const speed = powerUp.kind === 1;
    const pulse = 1 + Math.sin(now / 200 + powerUp.id) * 0.12;
    ctx.fillStyle = speed ? COLORS.speed : COLORS.rapid;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(powerUp.x, powerUp.y, POWER_UP_RADIUS * 1.8 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(powerUp.x, powerUp.y, POWER_UP_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = COLORS.background;
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(speed ? '»' : '✦', powerUp.x, powerUp.y + 1);
}

function drawPlayer(
    ctx: CanvasRenderingContext2D,
    art: Sprites | null,
    player: Player,
    isMe: boolean,
    scale: number,
    now: number,
) {
    const faction = factionOf(player.id);
    const color = faction === 'crustaceanz' ? COLORS.crustaceanz : COLORS.gopherz;
    const human = (player.flags & FLAG.human) !== 0;
    const { x, y, angle } = player;

    if (isMe) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y + PLAYER_RADIUS * 0.9, PLAYER_RADIUS * 1.3, PLAYER_RADIUS * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Spawn protection blinks the player; bots are a little faded so humans stand out.
    const blink = (player.flags & FLAG.protected) !== 0 && Math.floor(now / 150) % 2 === 0;
    ctx.globalAlpha = (human ? 1 : 0.8) * (blink ? 0.45 : 1);

    if (art) {
        shadow(ctx, x, y + PLAYER_RADIUS * 0.95, PLAYER_RADIUS * 1.05, PLAYER_RADIUS * 0.4);
        const body = art.bodies[faction][coatOf(player.id, faction)];
        // Aiming up, the blaster is held behind the body; otherwise in front of it.
        const behind = Math.sin(angle) < -0.35;
        if (behind) {
            drawBlaster(ctx, art.blaster, x, y, angle);
        }
        const size = BODY_SIZE[faction];
        const { width, height } = body;
        const fitTo = size / Math.max(width, height);
        ctx.drawImage(body, x - (width * fitTo) / 2, y - (height * fitTo) / 2, width * fitTo, height * fitTo);
        if (!behind) {
            drawBlaster(ctx, art.blaster, x, y, angle);
        }
    } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(angle) * (PLAYER_RADIUS + 12), y + Math.sin(angle) * (PLAYER_RADIUS + 12));
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, PLAYER_RADIUS, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;

    if ((player.flags & FLAG.shield) !== 0) {
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.95)';
        ctx.fillStyle = 'rgba(196, 181, 253, 0.15)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, PLAYER_RADIUS + 14 + Math.sin(now / 90) * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }

    const top = y - BODY_SIZE[faction] / 2;
    if (player.hp < MAX_HP) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
        ctx.fillRect(x - 22, top - 12, 44, 6);
        ctx.fillStyle = player.hp > 40 ? '#4ade80' : '#f87171';
        ctx.fillRect(x - 22, top - 12, (44 * player.hp) / MAX_HP, 6);
    }

    if (human && player.name) {
        // Text stays the same size on screen whatever the zoom, outlined so it reads on grass.
        ctx.font = `600 ${Math.round(13 / scale)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineJoin = 'round';
        const labelY = top - (player.hp < MAX_HP ? 16 : 4);
        ctx.strokeText(player.name, x, labelY);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(player.name, x, labelY);
    }
}

/** The blaster held at the aim angle, flipped when aiming left so its handle stays down. */
function drawBlaster(ctx: CanvasRenderingContext2D, blaster: HTMLImageElement, x: number, y: number, angle: number) {
    const width = BLASTER_WIDTH;
    const height = (blaster.naturalHeight / blaster.naturalWidth) * width;
    ctx.save();
    ctx.translate(x, y + 4);
    ctx.rotate(angle);
    if (Math.cos(angle) < 0) {
        ctx.scale(1, -1);
    }
    ctx.drawImage(blaster, PLAYER_RADIUS * 0.45, -height * 0.55, width, height);
    ctx.restore();
}
