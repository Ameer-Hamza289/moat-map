import { MongoClient } from 'mongodb';
const c = new MongoClient(process.env.MONGODB_URI); await c.connect();
const runs = await c.db().collection('runs').find({ input: /cal\.com/i }).sort({ updatedAt: -1 }).limit(4).toArray();
for (const r of runs) console.log(r.updatedAt, r.input, r.status, String(r.error).replace(/org_\w+/g,'org_X').slice(0,700), r.completed, r.cost?.credits, '\n spans:', (r.spans||[]).slice(-14).map(s=>`${s.kind}:${s.stage??''}:${s.model??s.endpoint??''}:${s.ok}`).join(' '), '\n');
await c.close();
