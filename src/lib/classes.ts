import { CLASSES, type Faction, type TroopClass } from './protocol';

/** What the client shows of each class: its size and HP on the map, the wait between adds, and its
 * role. Numbers match the class table in protocol/PROTOCOL.md. */
export const CLASS_INFO: Record<TroopClass, { radius: number; hp: number; waitSeconds: number; role: string }> = {
    grunt: { radius: 20, hp: 100, waitSeconds: 1, role: 'all-rounder' },
    heavy: { radius: 40, hp: 250, waitSeconds: 5, role: '250 HP, slow, hits hard' },
    scout: { radius: 14, hp: 50, waitSeconds: 2, role: 'fast, sees far, fragile' },
    sniper: { radius: 20, hp: 80, waitSeconds: 3, role: 'long range, slow fire' },
    medic: { radius: 20, hp: 100, waitSeconds: 3, role: 'heals allies nearby' },
};

export const MASCOTS: Record<Faction, Record<TroopClass, string>> = {
    gopherz: {
        grunt: 'Gopher',
        heavy: 'Big Gopher',
        scout: 'Mini Gopher',
        sniper: 'Gopher Ranger',
        medic: 'Gopher Doc',
    },
    crustaceanz: { grunt: 'Crab', heavy: 'Lobster', scout: 'Shrimp', sniper: 'Mantis Shrimp', medic: 'Hermit Crab' },
};

/** The class with the wire number, a grunt for one this client doesn't know. */
export function classOf(wire: number): TroopClass {
    return CLASSES[wire] ?? 'grunt';
}
