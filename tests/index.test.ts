import { getContainerRenderer } from '@astrojs/react/container-renderer';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { loadRenderers } from 'astro:container';
import { expect, test } from 'vitest';
import Index from '../src/pages/index.astro';

test('the watch page loads the war island and names both servers without JavaScript', async () => {
    const container = await AstroContainer.create({ renderers: await loadRenderers([getContainerRenderer()]) });

    const html = await container.renderToString(Index);

    expect(html).toContain('Burrow &amp; Borrow');
    expect(html).toContain('Laravel Go');
    expect(html).toContain('Laravel Rust');
    expect(html).toContain('astro-island');
});
