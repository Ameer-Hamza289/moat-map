import { redirect } from 'next/navigation';
import { APP_NAME } from '@/lib/config';
import { getSession, safeNext } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  cancelled: 'Sign-in was cancelled.',
  state: 'Your sign-in link expired. Please try again.',
  google: "Google didn't confirm your account. Please try again.",
  denied: "This Google account doesn't have access.",
  admin: 'Wrong admin email or password.',
  blocked: 'This account has been suspended. Contact support if you think this is a mistake.',
  locked: 'Too many sign-in attempts. Try again in 15 minutes.',
};

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const target = safeNext(next);
  const session = await getSession();
  if (session) redirect(session.admin ? '/admin' : target);

  return (
    <main className="grid min-h-dvh place-items-center bg-[#F5FAFE] px-5">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-[0_8px_30px_-12px_rgba(11,58,94,0.25)] ring-1 ring-[#0B3A5E]/10">
        <h1 className="text-2xl font-semibold tracking-tight text-[#0A1F33]">Sign in to {APP_NAME}</h1>
        <p className="mt-2 text-sm text-[#0A1F33]/65">Use your Google account to continue.</p>
        {error && (
          <p role="alert" className="mt-5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {ERRORS[error] ?? 'Something went wrong. Please try again.'}
          </p>
        )}
        <a
          href={`/api/auth/google?next=${encodeURIComponent(target)}`}
          className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl border border-[#0A1F33]/15 bg-white px-4 py-2.5 text-sm font-medium text-[#0A1F33] transition hover:bg-[#0A1F33]/[0.03] focus-visible:outline-2 focus-visible:outline-[#1D9BF0]"
        >
          <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          Continue with Google
        </a>
        <div className="my-6 flex items-center gap-3 text-xs text-[#0A1F33]/45">
          <span className="h-px flex-1 bg-[#0A1F33]/10" />Admin<span className="h-px flex-1 bg-[#0A1F33]/10" />
        </div>
        <form action="/api/auth/admin" method="post" className="space-y-3 text-left">
          <label className="block text-sm font-medium text-[#0A1F33]">
            Email
            <input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded-xl border border-[#0A1F33]/15 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]" />
          </label>
          <label className="block text-sm font-medium text-[#0A1F33]">
            Password
            <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded-xl border border-[#0A1F33]/15 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]" />
          </label>
          <button type="submit" className="w-full rounded-xl bg-[#0A1F33] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0A1F33]/90 focus-visible:outline-2 focus-visible:outline-[#1D9BF0]">
            Sign in as admin
          </button>
        </form>
        <a href="/" className="mt-6 inline-block text-sm text-[#0A1F33]/55 hover:text-[#0A1F33]">← Back home</a>
      </div>
    </main>
  );
}
