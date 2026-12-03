import 'dotenv/config';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../src/server/app.ts';
import { hydrateAllFromCloud } from '../src/server/storage/dataDir.ts';

const app = createApiApp();

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await hydrateAllFromCloud();
  } catch {
    // Fall back gracefully to local /tmp data directory
  }
  return (app as any)(req, res);
}
