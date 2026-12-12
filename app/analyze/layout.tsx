import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { Bricolage_Grotesque, Figtree, JetBrains_Mono } from 'next/font/google';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { APP_NAME } from '@/lib/config';
import { getSession } from '@/lib/auth';
import { listChats } from '@/lib/db';
import { MotionProvider } from '../(site)/motion';
import AppSidebar from './AppSidebar';

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display', axes: ['opsz', 'wdth'] });
const body = Figtree({ subsets: ['latin'], variable: '--font-body' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

// Same fonts, palette and motion settings as the landing (app/(site)/layout.tsx), plus the app sidebar.
export default async function AnalyzeLayout({ children }: { children: ReactNode }) {
  const session = (await getSession())!; // proxy.ts lets only signed-in users reach /analyze
  const [chats, jar] = await Promise.all([listChats(session.email), cookies()]);
  return (
    <div className={`${display.variable} ${body.variable} ${mono.variable} font-[family-name:var(--font-body)] text-[#0A1F33] antialiased`}>
      <MotionProvider>
        <SidebarProvider defaultOpen={jar.get('sidebar_state')?.value !== 'false'}>
          <AppSidebar appName={APP_NAME} user={{ email: session.email, name: session.name, picture: session.picture }} chats={chats} />
          <SidebarInset className="min-h-screen bg-[#F3F9FE]">
            <header className="sticky top-0 z-20 flex h-12 items-center gap-2 px-3"><SidebarTrigger /></header>
            {children}
          </SidebarInset>
        </SidebarProvider>
      </MotionProvider>
    </div>
  );
}
