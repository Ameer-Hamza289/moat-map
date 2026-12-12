'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Activity, Gauge, LayoutDashboard, MessageSquare, MessagesSquare, ScrollText, Server, Users } from 'lucide-react';

const NAV = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/users', label: 'Users', icon: Users },
  { href: '/admin/chats', label: 'Chats', icon: MessagesSquare },
  { href: '/admin/feedback', label: 'Feedback', icon: MessageSquare },
  { href: '/admin/runs', label: 'Runs & logs', icon: Activity },
  { href: '/admin/usage', label: 'Usage & limits', icon: Gauge },
  { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
  { href: '/admin/system', label: 'System', icon: Server },
];

export function Nav({ badges }: { badges: Record<string, number> }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto lg:flex-col">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === '/admin' ? path === href : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}
            className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${active ? 'bg-white/10 font-medium text-white' : 'text-white/65 hover:bg-white/5 hover:text-white'}`}>
            <Icon className="size-4" aria-hidden />
            <span className="flex-1">{label}</span>
            {!!badges[href] && <span className="rounded-full bg-[#1D9BF0] px-1.5 text-[11px] font-semibold text-white">{badges[href]}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/** A submit button that asks first. For destructive actions. */
export function ConfirmButton({ message, className, children }: { message: string; className?: string; children: ReactNode }) {
  return <button type="submit" className={className} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}
