// Where the strategy agent keeps its run checkpoints, site snapshots, run traces and prediction ledgers:
// MongoDB when MONGODB_URI is set, otherwise JSON files under .data/ (tests, or running without a database).
import { promises as fs } from 'fs';
import path from 'path';
import { db } from './db';

export type Kind = 'checkpoints' | 'snapshots' | 'runs' | 'predictions';
const KEEP_DAYS = 30; // checkpoints and traces are for resume and debugging; snapshots and prediction ledgers are kept for good

const useDb = () => !!process.env.MONGODB_URI;
const safe = (id: string) => id.replace(/[^\w.-]/g, '');
const fileOf = (kind: Kind, id: string) =>
  kind === 'predictions'
    ? path.join(process.env.PREDICTIONS_DIR ?? path.join(process.cwd(), '.data', 'predictions'), `${safe(id)}.json`)
    : kind === 'snapshots'
    ? path.join(process.env.STRATEGY_DATA_DIR ?? path.join(process.cwd(), '.data', 'strategy'), `${safe(id)}.json`)
    : path.join(process.env.RUNS_DIR ?? path.join(process.cwd(), '.data', 'runs'), `${safe(id)}${kind === 'checkpoints' ? '.checkpoint' : ''}.json`);

let expiry: Promise<unknown> | null = null;
async function col(kind: Kind) {
  const d = await db();
  expiry ??= Promise.all((['checkpoints', 'runs'] as const).map((k) =>
    d.collection(k).createIndex({ updatedAt: 1 }, { expireAfterSeconds: KEEP_DAYS * 86400 }),
  )).catch(() => { expiry = null; });
  return d.collection<{ _id: string }>(kind);
}

export async function load<T>(kind: Kind, id: string): Promise<T | null> {
  try {
    if (!useDb()) return JSON.parse(await fs.readFile(fileOf(kind, id), 'utf8'));
    const doc = await (await col(kind)).findOne({ _id: id });
    if (!doc) return null;
    const { _id, updatedAt, ...rest } = doc as any;
    return rest as T;
  } catch {
    return null;
  }
}

/** Save (replace) a document; returns where it went, for logs. */
export async function save(kind: Kind, id: string, doc: object): Promise<string> {
  if (!useDb()) {
    const file = fileOf(kind, id);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(doc, null, kind === 'checkpoints' ? 0 : 2));
    return file;
  }
  await (await col(kind)).replaceOne({ _id: id }, { ...doc, updatedAt: new Date() } as any, { upsert: true });
  return `mongodb:${kind}/${id}`;
}
