import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import healthHandler from './api/health';
import analyzeRecipeHandler from './api/ai/analyze-recipe';
import config from './vercel.json';

it('keeps API requests out of the SPA rewrite and routes dashboard deep links', () => {
  const spaRoutes = new RegExp(`^${config.rewrites[0].source}$`);
  expect(spaRoutes.test('/dashboard/excel-berita-acara')).toBe(true);
  expect(spaRoutes.test('/api')).toBe(false);
  expect(spaRoutes.test('/api/health')).toBe(false);
  expect(spaRoutes.test('/api/ai/analyze-recipe')).toBe(false);
});

it('serves health and recipe JSON through the Vercel handlers', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const server = createServer((req, res) => {
    const handler = req.url === '/api/health' ? healthHandler : analyzeRecipeHandler;
    handler(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No fixture server address');
  const origin = `http://127.0.0.1:${address.port}`;
  const analyze = (data: unknown) => fetch(`${origin}/api/ai/analyze-recipe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  try {
    const health = await fetch(`${origin}/api/health`);
    expect(health.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await health.json()).toEqual({ status: 'ok' });

    const invalid = await analyze({ recipeName: 'Resep QA', ingredients: [null] });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toHaveProperty('error');

    const valid = await analyze({ recipeName: 'Resep QA', portionSize: 2, ingredients: [{ name: 'Kopi QA', price: 4000 }] });
    expect(valid.status).toBe(200);
    expect(await valid.json()).toMatchObject({ estimatedPortionCost: 2000 });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    vi.unstubAllEnvs();
  }
});
