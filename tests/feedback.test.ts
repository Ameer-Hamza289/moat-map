// POST /api/feedback: needs a session, validates type + message/rating, stores it with the user's email.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ value: null as { email: string } | null }));
const insertOne = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth', () => ({ getSession: async () => session.value }));
vi.mock('@/lib/db', async (orig) => ({ ...(await orig<typeof import('@/lib/db')>()), feedback: async () => ({ insertOne }) }));

const { POST } = await import('@/app/api/feedback/route');
const { setCounterStore, MemoryStore } = await import('@/lib/limits');
const post = (body: unknown) =>
  POST(new Request('http://x/api/feedback', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));

describe('POST /api/feedback', () => {
  // A fresh counter store per test: the route is rate limited (8 requests a minute per user).
  beforeEach(() => { session.value = { email: 'a@b.co' }; insertOne.mockReset(); setCounterStore(new MemoryStore()); });

  it('rejects signed-out users', async () => {
    session.value = null;
    expect((await post({ type: 'bug', message: 'hi' })).status).toBe(401);
    expect(insertOne).not.toHaveBeenCalled();
  });

  it.each([
    ['no type', { message: 'hi' }],
    ['unknown type', { type: 'praise', message: 'hi' }],
    ['empty message', { type: 'bug', message: '' }],
    ['whitespace message', { type: 'bug', message: '   ' }],
    ['no message and no rating', { type: 'other' }],
    ['rating 0', { type: 'other', rating: 0 }],
    ['rating 6', { type: 'other', message: 'hi', rating: 6 }],
    ['fractional rating', { type: 'other', rating: 4.5 }],
    ['string rating', { type: 'other', rating: '5' }],
    ['too long', { type: 'bug', message: 'x'.repeat(5001) }],
    ['not JSON', 'nope'],
  ])('rejects %s', async (_, body) => {
    expect((await post(body)).status).toBe(400);
    expect(insertOne).not.toHaveBeenCalled();
  });

  it.each(['bug', 'enhancement', 'feature', 'other'])('stores a %s with the session email, not one from the body', async (type) => {
    const r = await post({ type, message: '  it broke  ', page: '/analyze', email: 'spoof@x.co' });
    expect(r.status).toBe(200);
    expect(insertOne).toHaveBeenCalledWith({ email: 'a@b.co', type, message: 'it broke', page: '/analyze', createdAt: expect.any(Date) });
  });

  it('stores a rating alongside the message', async () => {
    expect((await post({ type: 'other', message: 'love it', rating: 5 })).status).toBe(200);
    expect(insertOne).toHaveBeenCalledWith({ email: 'a@b.co', type: 'other', message: 'love it', rating: 5, createdAt: expect.any(Date) });
  });

  it('accepts a rating with no message and files it as resolved (nothing to reply to)', async () => {
    expect((await post({ type: 'other', rating: 3, page: '/analyze' })).status).toBe(200);
    const doc = insertOne.mock.calls[0][0];
    expect(doc).toEqual({ email: 'a@b.co', type: 'other', message: '', rating: 3, page: '/analyze', createdAt: expect.any(Date), resolvedAt: expect.any(Date) });
    expect(doc.resolvedAt).toBe(doc.createdAt);
  });

  it('keeps a rated message with text open for a reply', async () => {
    await post({ type: 'bug', message: 'slow', rating: 2 });
    expect(insertOne.mock.calls[0][0]).not.toHaveProperty('resolvedAt');
  });
});

describe('POST /api/feedback rate limit', () => {
  it('answers 429 past the per-minute limit, so a script cannot fill the collection', async () => {
    session.value = { email: 'spam@b.co' };
    insertOne.mockReset();
    setCounterStore(new MemoryStore());
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await post({ type: 'bug', message: `hi ${i}` })).status);
    expect(codes.slice(0, 8).every((c) => c === 200)).toBe(true);
    expect(codes.slice(8)).toEqual([429, 429]);
    expect(insertOne).toHaveBeenCalledTimes(8);
  });
});
