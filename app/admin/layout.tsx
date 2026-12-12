import type { ReactNode } from 'react';
import { ShieldCheck, LogOut } from 'lucide-react';
import { APP_NAME } from '@/lib/config';
import { getSession } from '@/lib/auth';
import { feedback } from '@/lib/db';
import { Nav } from './client';

export const dynamic = 'force-dynamic';

// The admin shell: a dark sidebar with the sections, the page on the right.
// Without the admin session proxy.ts lets through only /admin itself, whose page renders the sign-in form: no shell, no data.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session?.admin) return children;
  const openFeedback = await feedback().then((c) => c.countDocuments({ resolvedAt: null })).catch(() => 0);
  return (
    <div className="min-h-dvh bg-[#F3F9FE] text-[#0A1F33] lg:flex">
      <aside className="flex flex-col gap-4 bg-[#0A1F33] p-4 lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:shrink-0">
        <div className="flex items-center gap-2 px-2 text-white">
          <ShieldCheck className="size-5 text-[#1D9BF0]" aria-hidden />
          <div className="leading-tight">
            <p className="text-sm font-semibold">{APP_NAME}</p>
            <p className="text-[11px] text-white/50">Admin console</p>
          </div>
        </div>
        <Nav badges={{ '/admin/feedback': openFeedback }} />
        <div className="mt-auto hidden border-t border-white/10 pt-4 lg:block">
          <p className="truncate px-2 text-xs text-white/60">{session.email}</p>
          <form action="/api/auth/logout" method="post">
            <button className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white">
              <LogOut className="size-4" aria-hidden /> Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-5 py-8 lg:px-8">
        <div className="mx-auto max-w-6xl space-y-6">{children}</div>
        <form action="/api/auth/logout" method="post" className="mt-8 text-center lg:hidden">
          <button className="text-sm text-[#0A1F33]/60 underline">Sign out</button>
        </form>
      </main>
    </div>
  );
}
