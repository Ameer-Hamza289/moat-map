// The admin sign-in form, shown on /admin to anyone without the admin session.
import { ShieldCheck } from 'lucide-react';
import { APP_NAME } from '@/lib/config';

const ERRORS: Record<string, string> = {
  invalid: 'Wrong email or password.',
  locked: 'Too many sign-in attempts. Try again in 15 minutes.',
};

const input = 'mt-1 w-full rounded-xl border border-[#0A1F33]/15 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]';

export default function SignIn({ error }: { error?: string }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#0A1F33] px-5">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-6 text-[#1D9BF0]" aria-hidden />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#0A1F33]">Admin sign-in</h1>
            <p className="text-xs text-[#0A1F33]/60">{APP_NAME}</p>
          </div>
        </div>
        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{ERRORS[error] ?? 'Something went wrong. Please try again.'}</p>}
        <form action="/api/auth/admin" method="post" className="mt-6 space-y-4 text-[#0A1F33]">
          <label className="block text-sm font-medium">Email
            <input name="email" type="email" required autoComplete="username" className={input} />
          </label>
          <label className="block text-sm font-medium">Password
            <input name="password" type="password" required autoComplete="current-password" className={input} />
          </label>
          <button type="submit" className="w-full rounded-xl bg-[#0A1F33] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0A1F33]/90 focus-visible:outline-2 focus-visible:outline-[#1D9BF0]">
            Sign in
          </button>
        </form>
        <a href="/" className="mt-6 block text-center text-sm text-[#0A1F33]/55 hover:text-[#0A1F33]">← Back home</a>
      </div>
    </main>
  );
}
