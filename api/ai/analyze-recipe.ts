import { isIP } from 'node:net';
import { ipKeyGenerator } from 'express-rate-limit';
import { analyzeRecipe } from '../../recipe-analysis.mjs';

const WINDOW_MS = 15 * 60 * 1000;
const REQUEST_LIMIT = 100;
const MAX_TRACKED_CLIENTS = 10_000;
const MAX_REQUEST_BYTES = 100 * 1024;

const clients = new Map<string, number>();
let windowStart = 0;

export async function POST(request: Request) {
  const now = Date.now();
  if (now >= windowStart + WINDOW_MS) {
    clients.clear();
    windowStart = now;
  }

  const forwardedIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  const client = forwardedIp && isIP(forwardedIp) ? ipKeyGenerator(forwardedIp) : 'unknown';
  const hits = clients.get(client);
  if ((hits ?? 0) >= REQUEST_LIMIT || (hits === undefined && clients.size >= MAX_TRACKED_CLIENTS)) {
    return Response.json({ error: 'Too many requests, please try again later.' }, {
      status: 429,
      headers: { 'Retry-After': String(Math.ceil((windowStart + WINDOW_MS - now) / 1000)) },
    });
  }
  clients.set(client, (hits ?? 0) + 1);

  let body: unknown;
  try {
    const payload = await request.text();
    if (Buffer.byteLength(payload, 'utf8') > MAX_REQUEST_BYTES) {
      return Response.json({ error: 'Ukuran data resep melebihi batas.' }, { status: 413 });
    }
    body = JSON.parse(payload);
  } catch {
    return Response.json({ error: 'Data resep harus berupa JSON yang valid.' }, { status: 400 });
  }

  const result = await analyzeRecipe(body);
  return Response.json(result.body, { status: result.status });
}
