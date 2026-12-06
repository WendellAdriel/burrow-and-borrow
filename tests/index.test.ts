import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { expect, test } from 'vitest';
import Index from '../src/pages/index.astro';

test('the landing page offers both factions', async () => {
    const container = await AstroContainer.create();

    const html = await container.renderToString(Index);

    expect(html).toContain('Burrow &amp; Borrow');
    expect(html).toMatch(/data-faction="gopherz"[^>]*>[\s\S]*Gopherz/);
    expect(html).toMatch(/data-faction="crustaceanz"[^>]*>[\s\S]*Crustaceanz/);
});
