import type { Faction } from './protocol';

type Env = Partial<Record<'PUBLIC_GOPHERZ_URL' | 'PUBLIC_CRUSTACEANZ_URL', string>>;

const DEFAULTS: Record<Faction, string> = {
    gopherz: 'https://gopherz.laravel.cloud',
    crustaceanz: 'https://crustaceanz.laravel.cloud',
};

/** A faction server's URLs, from the env baked in at build time. Only Gopherz keeps the battle
 * history, since it saves both factions' totals. */
export function serverFor(
    faction: Faction,
    env: Env = import.meta.env,
): { socket: string; stats: string; troops: string; battles: string } {
    const configured = faction === 'gopherz' ? env.PUBLIC_GOPHERZ_URL : env.PUBLIC_CRUSTACEANZ_URL;
    const base = (configured || DEFAULTS[faction]).replace(/\/+$/, '');

    return {
        socket: `${base.replace(/^http/, 'ws')}/ws`,
        stats: `${base}/stats`,
        troops: `${base}/troops`,
        battles: `${base}/battles`,
    };
}
