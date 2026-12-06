import map from '../../protocol/map.json';
import { FLAG, MAX_HP, factionOf, type Bullet, type Player, type PowerUp } from './protocol';

export const COLORS = {
    gopherz: '#22d3ee',
    crustaceanz: '#fb923c',
    background: '#0b1020',
    grid: 'rgba(148, 163, 184, 0.07)',
    obstacle: '#334155',
    speed: '#facc15',
    rapid: '#f472b6',
};

const PLAYER_RADIUS = 20;
const BULLET_RADIUS = 4;
const POWER_UP_RADIUS = 15;
const GRID = 100;

export interface Scene {
    players: Player[];
    bullets: Bullet[];
    powerUps: PowerUp[];
    /** The receiving player's ID; the camera follows them. */
    me: number;
    /** Milliseconds, for blinking and pulsing. */
    now: number;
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

export function draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, scene: Scene): void {
    const { width, height, dpr } = fit(canvas);
    const me = scene.players.find((player) => player.id === scene.me);
    const scale = zoom(width, height);
    const cameraX = me?.x ?? map.width / 2;
    const cameraY = me?.y ?? map.height / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.background;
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

    drawArena(ctx, view);
    for (const powerUp of scene.powerUps) {
        if (visible(powerUp.x, powerUp.y)) {
            drawPowerUp(ctx, powerUp, scene.now);
        }
    }
    for (const bullet of scene.bullets) {
        if (visible(bullet.x, bullet.y)) {
            ctx.fillStyle = bullet.faction === 1 ? COLORS.crustaceanz : COLORS.gopherz;
            ctx.beginPath();
            ctx.arc(bullet.x, bullet.y, BULLET_RADIUS, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    // The receiving player is drawn last, on top of everyone near them.
    for (const player of [...scene.players].reverse()) {
        if (player.hp > 0 && visible(player.x, player.y)) {
            drawPlayer(ctx, player, player.id === scene.me, scale, scene.now);
        }
    }
}

function drawArena(ctx: CanvasRenderingContext2D, view: { left: number; right: number; top: number; bottom: number }) {
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = Math.max(0, Math.ceil(view.left / GRID) * GRID); x <= Math.min(map.width, view.right); x += GRID) {
        ctx.moveTo(x, Math.max(0, view.top));
        ctx.lineTo(x, Math.min(map.height, view.bottom));
    }
    for (let y = Math.max(0, Math.ceil(view.top / GRID) * GRID); y <= Math.min(map.height, view.bottom); y += GRID) {
        ctx.moveTo(Math.max(0, view.left), y);
        ctx.lineTo(Math.min(map.width, view.right), y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, map.width, map.height);

    for (const [faction, zone] of Object.entries(map.spawns)) {
        ctx.fillStyle = faction === 'gopherz' ? 'rgba(34, 211, 238, 0.07)' : 'rgba(251, 146, 60, 0.07)';
        ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
    }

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

function drawPowerUp(ctx: CanvasRenderingContext2D, powerUp: PowerUp, now: number) {
    const speed = powerUp.kind === 1;
    const pulse = 1 + Math.sin(now / 200 + powerUp.id) * 0.12;
    ctx.fillStyle = speed ? COLORS.speed : COLORS.rapid;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(powerUp.x, powerUp.y, POWER_UP_RADIUS * 1.8 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(powerUp.x, powerUp.y, POWER_UP_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.background;
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(speed ? '»' : '✦', powerUp.x, powerUp.y + 1);
}

function drawPlayer(ctx: CanvasRenderingContext2D, player: Player, isMe: boolean, scale: number, now: number) {
    const crab = factionOf(player.id) === 'crustaceanz';
    const color = crab ? COLORS.crustaceanz : COLORS.gopherz;
    const human = (player.flags & FLAG.human) !== 0;
    const { x, y, angle } = player;

    // Spawn protection blinks the player; bots are faded so humans stand out.
    const blink = (player.flags & FLAG.protected) !== 0 && Math.floor(now / 150) % 2 === 0;
    ctx.globalAlpha = (human ? 1 : 0.55) * (blink ? 0.45 : 1);

    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * (PLAYER_RADIUS + 12), y + Math.sin(angle) * (PLAYER_RADIUS + 12));
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    if (crab) {
        // A Crustacean's hard shell: a rounded square turned with its aim.
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.roundRect(-PLAYER_RADIUS, -PLAYER_RADIUS, PLAYER_RADIUS * 2, PLAYER_RADIUS * 2, 9);
        ctx.restore();
    } else {
        ctx.arc(x, y, PLAYER_RADIUS, 0, Math.PI * 2);
    }
    ctx.fill();
    if (isMe) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if ((player.flags & FLAG.shield) !== 0) {
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.9)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, PLAYER_RADIUS + 10 + Math.sin(now / 90) * 2, 0, Math.PI * 2);
        ctx.stroke();
    }

    if (player.hp < MAX_HP) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
        ctx.fillRect(x - 22, y - PLAYER_RADIUS - 14, 44, 6);
        ctx.fillStyle = player.hp > 40 ? '#4ade80' : '#f87171';
        ctx.fillRect(x - 22, y - PLAYER_RADIUS - 14, (44 * player.hp) / MAX_HP, 6);
    }

    if (human && player.name) {
        // Text stays the same size on screen whatever the zoom.
        ctx.font = `${Math.round(13 / scale)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(player.name, x, y - PLAYER_RADIUS - (player.hp < MAX_HP ? 18 : 6));
    }
}
