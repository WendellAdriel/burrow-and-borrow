import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { expect, test } from 'vitest';
import Index from '../src/pages/index.astro';
import Play from '../src/pages/play.astro';

test('the landing page offers both factions', async () => {
    const container = await AstroContainer.create();

    const html = await container.renderToString(Index);

    expect(html).toContain('Burrow &amp; Borrow');
    expect(html).toContain('href="/play?faction=gopherz"');
    expect(html).toContain('href="/play?faction=crustaceanz"');
});

test('the play page holds the faction link until the arena opens', async () => {
    const container = await AstroContainer.create();

    const html = await container.renderToString(Play);

    expect(html).toContain('arena opens soon');
    expect(html).toContain('href="/"');
});
