import type { Faction } from './protocol';

export interface AddedTroop {
    id: number;
    tag: string;
    faction: Faction;
    x: number;
    y: number;
}

export type AddResult =
    | { kind: 'added'; troop: AddedTroop }
    | { kind: 'wait'; millis: number }
    | { kind: 'full' }
    | { kind: 'error'; message: string };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Adds one troop to a faction with `POST /troops`. The request has no body, so browsers send it
 * without a CORS preflight. */
export async function addTroop(url: string, send: Fetch = fetch): Promise<AddResult> {
    let response: Response;
    try {
        response = await send(url, { method: 'POST' });
    } catch {
        return { kind: 'error', message: 'The server could not be reached.' };
    }

    // A proxy in between may answer with no body or with HTML, so the body is read with care.
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    switch (response.status) {
        case 201:
            return body ? { kind: 'added', troop: body as unknown as AddedTroop } : unreadable(response);
        case 429: {
            const millis = Number(body?.retryAfterMillis);

            return { kind: 'wait', millis: Number.isFinite(millis) && millis > 0 ? millis : DEFAULT_WAIT_MS };
        }
        case 409:
            return { kind: 'full' };
        default:
            return unreadable(response);
    }
}

/** The server allows one add a second, so a 429 without a time waits that long. */
const DEFAULT_WAIT_MS = 1000;

function unreadable(response: Response): AddResult {
    return { kind: 'error', message: `The server answered ${response.status}.` };
}
