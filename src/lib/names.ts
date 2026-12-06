// Ported from Gopher Swarm's arena/names.go so both games refuse the same names.

/** Rejected anywhere inside a word, even when dots, spaces, or digits hide them, as in "n.a.z.i" or "sh1t". */
const OFFENSIVE_PARTS = [
    'bastard',
    'bitch',
    'dildo',
    'faggot',
    'fuck',
    'hitler',
    'jizz',
    'nigg',
    'penis',
    'porn',
    'pussy',
    'retard',
    'shit',
    'slut',
    'tranny',
    'twat',
    'vagina',
    'whore',
];

/** Rejected only as whole words, because they hide inside ordinary names such as "Cass" or "Scunthorpe". */
const OFFENSIVE_WORDS = new Set([
    'anal',
    'ass',
    'asshole',
    'chink',
    'cock',
    'cum',
    'cunt',
    'dick',
    'dyke',
    'fag',
    'fags',
    'kike',
    'nazi',
    'nazis',
    'rape',
    'spic',
    'tit',
    'tits',
    'wank',
    'cunts',
    'dicks',
]);

const LOOKALIKES: Record<string, string> = {
    0: 'o',
    1: 'i',
    3: 'e',
    4: 'a',
    5: 's',
    7: 't',
    '@': 'a',
    $: 's',
    '!': 'i',
};

/** Whether `name` reads as a slur or profanity once its lookalike characters become the letters they stand for. */
export function isOffensive(name: string): boolean {
    // Digits with no lookalike, in any script, and combining marks are dropped rather than splitting a
    // word, so "fu2ck" still reads as one and "İ" reads as "i" once lowercased.
    const plain = [...name.toLowerCase()]
        .map((char) => LOOKALIKES[char] ?? char)
        .join('')
        .replace(/[\p{Nd}\p{M}]/gu, '');
    const words = spelledOut(plain.split(/[^\p{L}]+/u).filter(Boolean));

    return words.some((word) => OFFENSIVE_WORDS.has(word) || OFFENSIVE_PARTS.some((part) => word.includes(part)));
}

/** Joins runs of single letters into one word, so "f u c k" is checked as "fuck" while "Push It" stays two words. */
function spelledOut(words: string[]): string[] {
    const joined: string[] = [];
    let run = '';
    for (const word of words) {
        if ([...word].length === 1) {
            run += word;
            continue;
        }
        if (run) {
            joined.push(run);
            run = '';
        }
        joined.push(word);
    }
    if (run) {
        joined.push(run);
    }

    return joined;
}
