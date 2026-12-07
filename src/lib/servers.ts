import type { Faction } from './protocol';

type Env = Partial<Record<'PUBLIC_GOPHERZ_URL' | 'PUBLIC_CRUSTACEANZ_URL', string>>;

const DEFAULTS: Record<Faction, string> = {
    gopherz: 'https://gopherz.laravel.cloud',
    crustaceanz: 'https://crustaceanz.laravel.cloud',
};

/** The faction server's game socket, stats, and hall of fame URLs, from the env baked in at build
 * time. Only the Gopherz server keeps the hall of fame, since it sees both factions' scores. */
export function serverFor(
    faction: Faction,
    env: Env = import.meta.env,
): { socket: string; stats: string; leaderboard: string } {
    const configured = faction === 'gopherz' ? env.PUBLIC_GOPHERZ_URL : env.PUBLIC_CRUSTACEANZ_URL;
    const base = (configured || DEFAULTS[faction]).replace(/\/+$/, '');

    return {
        socket: `${base.replace(/^http/, 'ws')}/ws`,
        stats: `${base}/stats`,
        leaderboard: `${base}/leaderboard`,
    };
}
