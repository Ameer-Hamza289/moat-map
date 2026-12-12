// Upsert the admin account from ADMIN_EMAIL / ADMIN_PASSWORD into MongoDB `users`.
// Usage: npm run seed:admin
import { MongoClient } from 'mongodb';
import { hashPassword } from '../lib/password';

async function main() {
  const uri = process.env.MONGODB_URI;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!uri) throw new Error('MONGODB_URI is required (.env.local)');
  if (!email) throw new Error('ADMIN_EMAIL is required (.env.local)');
  if (!password || password.length < 8) throw new Error('ADMIN_PASSWORD is required (8+ chars)');

  const client = new MongoClient(uri);
  await client.connect();
  try {
    const users = client.db().collection('users');
    const now = new Date();
    const passwordHash = hashPassword(password);

    const result = await users.updateOne(
      { _id: email as any },
      {
        $set: { passwordHash, role: 'admin' as const, updatedAt: now },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );

    const action = result.upsertedCount ? 'created' : 'updated';
    console.log(`✓ Admin ${action}: ${email} (role=admin)`);
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error('✗ seed-admin failed:', (e as Error).message);
  process.exit(1);
});
