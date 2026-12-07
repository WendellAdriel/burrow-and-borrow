import type { Faction } from './protocol';
import { coatOf, sprites } from './sprites';

export interface Score {
    name: string;
    /** The player's ID, which picks the coat their mascot wears on the card. */
    id: number;
    faction: Faction;
    score: number;
    seconds: number;
    killer: string;
    killerFaction: Faction;
}

const width = 1200;
const height = 630;
const site = 'burrow-and-borrow.laravel.cloud';
const font = 'ui-sans-serif, system-ui, sans-serif';

const FACTION = {
    gopherz: { name: 'Gopherz', stack: 'Laravel Go', color: '#22d3ee' },
    crustaceanz: { name: 'Crustaceanz', stack: 'Laravel Rust', color: '#fb923c' },
} as const;

/** Draws a 1200×630 card with the player's session score, sized for social previews. */
export async function drawScoreCard(score: Score): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error('This browser cannot draw the score card.');
    }

    // The card still works without the icon.
    const [icon] = await Promise.all([loadImage('/apple-touch-icon.png').catch(() => null), document.fonts.ready]);
    const art = sprites();
    const side = FACTION[score.faction];

    ctx.fillStyle = '#13261a';
    ctx.fillRect(0, 0, width, height);
    if (art) {
        const pattern = ctx.createPattern(art.grass, 'repeat');
        if (pattern) {
            pattern.setTransform(new DOMMatrix().scale(0.6));
            ctx.fillStyle = pattern;
            ctx.fillRect(0, 0, width, height);
        }
    }
    // Darkens the grass on the left so the text reads, and leaves the mascot's side brighter.
    const shade = ctx.createLinearGradient(0, 0, width, 0);
    shade.addColorStop(0, 'rgba(8, 16, 12, 0.88)');
    shade.addColorStop(0.6, 'rgba(8, 16, 12, 0.7)');
    shade.addColorStop(1, 'rgba(8, 16, 12, 0.25)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);

    if (art) {
        const body = art.bodies[score.faction][coatOf(score.id, score.faction)];
        const size = 340;
        const fitTo = size / Math.max(body.width, body.height);
        const [w, h] = [body.width * fitTo, body.height * fitTo];
        const [cx, cy] = [width - 230, height / 2 + 20];
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + h / 2 - 10, w * 0.45, 26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(body, cx - w / 2, cy - h / 2, w, h);
        const blaster = art.blaster;
        const bw = 190;
        const bh = (blaster.naturalHeight / blaster.naturalWidth) * bw;
        ctx.save();
        ctx.translate(cx + 40, cy + 40);
        ctx.rotate(-0.25);
        ctx.drawImage(blaster, 0, -bh / 2, bw, bh);
        ctx.restore();
    }

    if (icon) {
        ctx.drawImage(icon, 80, 64, 88, 88);
    }
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 54px ${font}`;
    ctx.fillText('Burrow & Borrow', 190, 126);

    ctx.fillStyle = side.color;
    ctx.font = `600 36px ${font}`;
    ctx.fillText(fit(ctx, score.name, 700), 80, 250);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 26px ${font}`;
    ctx.fillText(`${side.name} · ${side.stack}`, 80, 290);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 140px ${font}`;
    const points = String(score.score);
    ctx.fillText(points, 74, 430);
    const pointsWidth = ctx.measureText(points).width;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 44px ${font}`;
    ctx.fillText('pts', 74 + pointsWidth + 18, 430);

    // The killer's name takes their faction's color.
    ctx.font = `400 30px ${font}`;
    const played = `Played ${formatDuration(score.seconds)} · taken out by `;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(played, 80, 490);
    ctx.fillStyle = FACTION[score.killerFaction].color;
    ctx.fillText(fit(ctx, score.killer, 760 - ctx.measureText(played).width), 80 + ctx.measureText(played).width, 490);

    ctx.fillStyle = '#facc15';
    ctx.font = `600 30px ${font}`;
    ctx.fillText(`Can you beat it? ${site}`, 80, 566);

    return new Promise((resolve, reject) =>
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('The score card could not be saved.'))),
            'image/png',
        ),
    );
}

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`Could not load ${src}.`));
        image.src = src;
    });
}

/** Shortens text with an ellipsis until it fits maxWidth in the current font. */
function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    let fitted = text;
    while (fitted.length > 1 && ctx.measureText(fitted).width > maxWidth) {
        fitted = fitted.slice(0, -2) + '…';
    }

    return fitted;
}

export function formatDuration(seconds: number): string {
    const whole = Math.max(1, Math.round(seconds));
    if (whole < 60) {
        return `${whole}s`;
    }

    return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
}
