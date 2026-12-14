import express from 'express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiRouter } from './server-api.ts';

const app = express();
if (process.env.VERCEL === '1') app.set('trust proxy', 1);
app.use('/api', createApiRouter());

export default function handler(request: IncomingMessage, response: ServerResponse) {
  app(request, response);
}
