import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { expect, test } from 'vitest';
import Index from '../src/pages/index.astro';

test('the landing page offers both factions with their live stats', async () => {
    const container = await AstroContainer.create();

    const html = await container.renderToString(Index);

    expect(html).toContain('Burrow &amp; Borrow');
    expect(html).toContain('action="/play"');
    expect(html).toMatch(/<input[^>]*name="name"[^>]*required/);
    expect(html).toMatch(/value="gopherz"[^>]*data-stats="https:\/\/gopherz\.laravel\.cloud\/stats"/);
    expect(html).toMatch(/value="crustaceanz"[^>]*data-stats="https:\/\/crustaceanz\.laravel\.cloud\/stats"/);
});

test('the landing page explains the goal and the controls for keyboard and touch', async () => {
    const container = await AstroContainer.create();

    const html = await container.renderToString(Index);

    expect(html).toContain('How to play');
    expect(html).toContain('<kbd>Space</kbd>');
    expect(html).toContain('Right stick to aim and fire');
});
