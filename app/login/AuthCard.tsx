// The sign-in and sign-up card: Google, or email and password.
import Link from 'next/link';
import { APP_NAME } from '@/lib/config';

const ERRORS: Record<string, string> = {
  cancelled: 'Sign-in was cancelled.',
  state: 'Your sign-in link expired. Please try again.',
  google: "Google didn't confirm your account. Please try again.",
  denied: "This account doesn't have access.",
  blocked: 'This account has been suspended. Contact support if you think this is a mistake.',
  password: 'Wrong email or password.',
  exists: 'An account with this email already exists. Sign in instead (with Google if that is how you joined).',
  weak: 'Use a password of at least 8 characters.',
  invalid: 'Enter a valid email address.',
  locked: 'Too many attempts. Try again in 15 minutes.',
  server: 'Something went wrong on our side. Please try again.',
};

const input = 'mt-1 w-full rounded-xl border border-[#0A1F33]/15 px-3 py-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]';

export default function AuthCard({ mode, next, error }: { mode: 'login' | 'signup'; next: string; error?: string }) {
  const signup = mode === 'signup';
  const q = `next=${encodeURIComponent(next)}`;
  return (
    <main className="grid min-h-dvh place-items-center bg-[#F5FAFE] px-5 py-10">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-[0_8px_30px_-12px_rgba(11,58,94,0.25)] ring-1 ring-[#0B3A5E]/10">
        <h1 className="text-center text-2xl font-semibold tracking-tight text-[#0A1F33]">{signup ? 'Create your account' : `Sign in to ${APP_NAME}`}</h1>
        <p className="mt-2 text-center text-sm text-[#0A1F33]/65">{signup ? `Start using ${APP_NAME}.` : 'Welcome back.'}</p>
        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{ERRORS[error] ?? 'Something went wrong. Please try again.'}</p>}

        <a href={`/api/auth/google?${q}`}
          className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl border border-[#0A1F33]/15 bg-white px-4 py-2.5 text-sm font-medium text-[#0A1F33] transition hover:bg-[#0A1F33]/[0.03] focus-visible:outline-2 focus-visible:outline-[#1D9BF0]">
          <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          Continue with Google
        </a>

        <div className="my-6 flex items-center gap-3 text-xs text-[#0A1F33]/45">
          <span className="h-px flex-1 bg-[#0A1F33]/10" />or with email<span className="h-px flex-1 bg-[#0A1F33]/10" />
        </div>

        <form action={signup ? '/api/auth/signup' : '/api/auth/password'} method="post" className="space-y-3 text-[#0A1F33]">
          <input type="hidden" name="next" value={next} />
          {signup && (
            <label className="block text-sm font-medium">Name <span className="font-normal text-[#0A1F33]/50">(optional)</span>
              <input name="name" type="text" maxLength={100} autoComplete="name" className={input} />
            </label>
          )}
          <label className="block text-sm font-medium">Email
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <label className="block text-sm font-medium">Password
            <input name="password" type="password" required minLength={signup ? 8 : undefined} autoComplete={signup ? 'new-password' : 'current-password'} className={input} />
            {signup && <span className="mt-1 block text-xs font-normal text-[#0A1F33]/50">At least 8 characters.</span>}
          </label>
          <button type="submit" className="w-full rounded-xl bg-[#0A1F33] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0A1F33]/90 focus-visible:outline-2 focus-visible:outline-[#1D9BF0]">
            {signup ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[#0A1F33]/65">
          {signup ? 'Already have an account? ' : 'New here? '}
          <Link href={`${signup ? '/login' : '/signup'}?${q}`} className="font-medium text-[#0B5CAD] hover:underline">{signup ? 'Sign in' : 'Create an account'}</Link>
        </p>
        <Link href="/" className="mt-3 block text-center text-sm text-[#0A1F33]/55 hover:text-[#0A1F33]">← Back home</Link>
      </div>
    </main>
  );
}
