import { createServer } from 'node:http';
import { once } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import express from 'express';
import { GET } from './api/health';
import { POST } from './api/ai/analyze-recipe';
import { createApiRouter } from './server-api';
import config from './vercel.json';

const validRecipe = { recipeName: 'Resep QA', portionSize: 2, ingredients: [{ name: 'Kopi QA', price: 4000 }] };
const request = (body: string, client = '192.0.2.10') => new Request('https://staging.example.test/api/ai/analyze-recipe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-vercel-forwarded-for': client },
  body,
});

afterEach(() => vi.unstubAllEnvs());

it('keeps API requests out of the SPA rewrite and routes dashboard deep links', () => {
  const spaRoutes = new RegExp(`^${config.rewrites[0].source}$`);
  expect(spaRoutes.test('/dashboard/excel-berita-acara')).toBe(true);
  expect(spaRoutes.test('/api')).toBe(false);
  expect(spaRoutes.test('/api/health')).toBe(false);
  expect(spaRoutes.test('/api/ai/analyze-recipe')).toBe(false);
});

it('serves the health route using the Vercel Web Response contract', async () => {
  const health = GET();
  expect(health).toBeInstanceOf(Response);
  expect(health.status).toBe(200);
  expect(health.headers.get('content-type')).toMatch(/^application\/json/);
  expect(await health.json()).toEqual({ status: 'ok' });
});

it('accepts valid recipes and rejects malformed or oversized requests on Vercel', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const malformed = await POST(request('{'));
  expect(malformed.status).toBe(400);
  expect(await malformed.json()).toHaveProperty('error');

  const invalid = await POST(request(JSON.stringify({ recipeName: 'Resep QA', ingredients: [null] })));
  expect(invalid.status).toBe(400);
  const oversized = await POST(request(JSON.stringify({ recipeName: 'x'.repeat(103_000), ingredients: [] })));
  expect(oversized.status).toBe(413);

  const valid = await POST(request(JSON.stringify(validRecipe)));
  expect(valid.status).toBe(200);
  expect(await valid.json()).toMatchObject({ estimatedPortionCost: 2000 });
});

it('limits the Vercel recipe endpoint per client and per instance', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  for (let i = 0; i < 100; i++) {
    const response = await POST(request(JSON.stringify(validRecipe), '192.0.2.20'));
    expect(response.status).toBe(200);
  }
  const rejected = await POST(request(JSON.stringify(validRecipe), '192.0.2.20'));
  expect(rejected.status).toBe(429);
  expect(Number(rejected.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await POST(request(JSON.stringify(validRecipe), '192.0.2.21'))).status).toBe(200);
});

it('serves the existing local Express paths using the same recipe service', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const app = express();
  app.use('/api', createApiRouter());
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No fixture server address');
    const origin = `http://127.0.0.1:${address.port}`;
    expect(await (await fetch(`${origin}/api/health`)).json()).toEqual({ status: 'ok' });
    const valid = await fetch(`${origin}/api/ai/analyze-recipe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(validRecipe),
    });
    expect(valid.status).toBe(200);
    expect(await valid.json()).toMatchObject({ estimatedPortionCost: 2000 });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
