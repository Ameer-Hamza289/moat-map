// Send reports to the user's own Notion via a public Notion connection (OAuth).
// The tokens are stored per user in MongoDB, encrypted with a key derived from AUTH_SECRET.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { users } from './db';

const API = 'https://api.notion.com/v1';
const VERSION = '2026-12-01';

export type NotionTokens = { access: string; refresh?: string | null; workspace?: string | null };

// AES-256-GCM, keyed off AUTH_SECRET: a leaked database row alone doesn't give anyone the Notion tokens.
const key = () => {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error('AUTH_SECRET must be set (32+ chars)');
  return createHash('sha256').update(`notion:${s}`).digest();
};

export function sealTokens(t: NotionTokens): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(t)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url');
}

export function openTokens(sealed?: string): NotionTokens | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const t = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
    return typeof t.access === 'string' ? t : null;
  } catch {
    return null;
  }
}

export async function getNotion(email: string) {
  return openTokens((await (await users()).findOne({ _id: email }))?.notion ?? undefined);
}

export async function setNotion(email: string, tokens: NotionTokens | null) {
  await (await users()).updateOne({ _id: email }, { $set: { notion: tokens ? sealTokens(tokens) : null } }, { upsert: true });
}

const basic = () => 'Basic ' + Buffer.from(`${process.env.NOTION_CLIENT_ID}:${process.env.NOTION_CLIENT_SECRET}`).toString('base64');

async function tokenCall(body: Record<string, string>): Promise<NotionTokens | null> {
  const res = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { Authorization: basic(), 'Content-Type': 'application/json', 'Notion-Version': VERSION },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const j = await res.json();
  return j.access_token ? { access: j.access_token, refresh: j.refresh_token ?? null, workspace: j.workspace_name ?? null } : null;
}

export const exchangeCode = (code: string, redirectUri: string) =>
  tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });

/** Title from the first Markdown heading, else the fallback; Notion caps rich text at 2000 chars. */
export function titleOf(markdown: string, fallback: string) {
  const h = markdown.match(/^#{1,3}\s+(.+)$/m)?.[1]?.replace(/[*_`]/g, '').trim();
  return (h || fallback || 'Report').slice(0, 200);
}

async function createPage(access: string, title: string, markdown: string) {
  return fetch(`${API}/pages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json', 'Notion-Version': VERSION },
    // Workspace parent: a private page in the user's own workspace, no page picking needed.
    body: JSON.stringify({ parent: { workspace: true }, properties: { title: { title: [{ text: { content: title } }] } }, markdown }),
  });
}

/**
 * Create the page; on an expired token, refresh once and retry.
 * Returns the page URL plus the tokens to store again when they were refreshed, or `connect` when the user must reconnect.
 */
export async function pushPage(tokens: NotionTokens, title: string, markdown: string):
  Promise<{ url: string; tokens?: NotionTokens } | { connect: true } | { error: string }> {
  let res = await createPage(tokens.access, title, markdown);
  let fresh: NotionTokens | undefined;
  if (res.status === 401 && tokens.refresh) {
    const r = await tokenCall({ grant_type: 'refresh_token', refresh_token: tokens.refresh });
    if (r) {
      fresh = { ...r, workspace: r.workspace ?? tokens.workspace };
      res = await createPage(fresh.access, title, markdown);
    }
  }
  if (res.status === 401) return { connect: true };
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    return { error: res.status === 429 ? 'Notion is busy, try again in a minute.' : j.message || `Notion error ${res.status}` };
  }
  const page = await res.json();
  return { url: page.url, tokens: fresh };
}
