'use server';
// Admin-only mutations. Each re-checks the admin session and writes an audit-log entry.
import { ObjectId } from 'mongodb';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { audit, limits, requireAdmin, today } from '@/lib/admin';
import { chats, feedback, forgetBlocked, users } from '@/lib/db';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const email = (f: FormData) => str(f, 'email').toLowerCase();
const oid = (f: FormData) => (ObjectId.isValid(str(f, 'id')) ? new ObjectId(str(f, 'id')) : null);

function done(f: FormData) {
  revalidatePath('/admin', 'layout');
  const back = str(f, 'back'); // where to go after deleting the thing the page was showing
  if (back.startsWith('/admin')) redirect(back);
}

// ---------- Feedback ----------
export async function resolveFeedback(f: FormData) {
  const a = await requireAdmin(); const id = oid(f); if (!id) return;
  await (await feedback()).updateOne({ _id: id }, { $set: { resolvedAt: new Date() } });
  await audit(a.email, 'feedback.resolve', String(id)); done(f);
}
export async function reopenFeedback(f: FormData) {
  const a = await requireAdmin(); const id = oid(f); if (!id) return;
  await (await feedback()).updateOne({ _id: id }, { $set: { resolvedAt: null } });
  await audit(a.email, 'feedback.reopen', String(id)); done(f);
}
export async function deleteFeedback(f: FormData) {
  const a = await requireAdmin(); const id = oid(f); if (!id) return;
  await (await feedback()).deleteOne({ _id: id });
  await audit(a.email, 'feedback.delete', String(id)); done(f);
}

// ---------- Users ----------
export async function blockUser(f: FormData) {
  const a = await requireAdmin(); const e = email(f); if (!e) return;
  await (await users()).updateOne({ _id: e }, { $set: { blocked: true, blockedAt: new Date() } }, { upsert: true });
  forgetBlocked(e);
  await audit(a.email, 'user.suspend', e, str(f, 'reason') || undefined); done(f);
}
export async function unblockUser(f: FormData) {
  const a = await requireAdmin(); const e = email(f); if (!e) return;
  await (await users()).updateOne({ _id: e }, { $set: { blocked: false }, $unset: { blockedAt: '' } });
  forgetBlocked(e);
  await audit(a.email, 'user.restore', e); done(f);
}
export async function deleteUserChats(f: FormData) {
  const a = await requireAdmin(); const e = email(f); if (!e) return;
  const r = await (await chats()).deleteMany({ email: e });
  await audit(a.email, 'user.delete_chats', e, `${r.deletedCount} chats`); done(f);
}

// ---------- Usage ----------
/** Give a user back today's research budget (the app-wide counter keeps what they already spent). */
export async function resetUserQuota(f: FormData) {
  const a = await requireAdmin(); const e = email(f); if (!e || e === '*') return;
  await (await limits()).deleteOne({ _id: `credits:${e}:${today()}` });
  await audit(a.email, 'usage.reset_quota', e); done(f);
}
/** Free a stuck "one run at a time" lock. */
export async function releaseLock(f: FormData) {
  const a = await requireAdmin(); const e = email(f); if (!e) return;
  await (await limits()).deleteOne({ _id: `lock:${e}` });
  await audit(a.email, 'usage.release_lock', e); done(f);
}

// ---------- Chats ----------
export async function deleteChat(f: FormData) {
  const a = await requireAdmin(); const id = str(f, 'id'); if (!id) return;
  const c = await (await chats()).findOneAndDelete({ _id: id });
  await audit(a.email, 'chat.delete', id, c ? `${c.email}: ${c.title}` : undefined); done(f);
}
