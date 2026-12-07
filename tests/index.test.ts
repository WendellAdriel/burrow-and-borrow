import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { expect, test } from 'vitest';
import Index from '../src/pages/index.astro';

test('the landing page names both factions and their servers', async () => {
    const container = await AstroContainer.create();

    const html = await container.renderToString(Index);

    expect(html).toContain('Burrow &amp; Borrow');
    expect(html).toContain('Laravel Go');
    expect(html).toContain('Laravel Rust');
});
