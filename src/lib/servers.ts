import type { Faction } from './protocol';

type Env = Partial<Record<'PUBLIC_GOPHERZ_URL' | 'PUBLIC_CRUSTACEANZ_URL', string>>;

const DEFAULTS: Record<Faction, string> = {
    gopherz: 'https://gopherz.laravel.cloud',
    crustaceanz: 'https://crustaceanz.laravel.cloud',
};

/** The faction server's game socket and stats URLs, from the env baked in at build time. */
export function serverFor(faction: Faction, env: Env = import.meta.env): { socket: string; stats: string } {
    const configured = faction === 'gopherz' ? env.PUBLIC_GOPHERZ_URL : env.PUBLIC_CRUSTACEANZ_URL;
    const base = (configured || DEFAULTS[faction]).replace(/\/+$/, '');

    return { socket: `${base.replace(/^http/, 'ws')}/ws`, stats: `${base}/stats` };
}
