import type { ReactNode } from 'react';
import { Bricolage_Grotesque, Figtree, JetBrains_Mono } from 'next/font/google';
import { MotionProvider } from '../(site)/motion';

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display', axes: ['opsz', 'wdth'] });
const body = Figtree({ subsets: ['latin'], variable: '--font-body' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

// Same fonts, palette and motion settings as the landing (app/(site)/layout.tsx).
export default function AnalyzeLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${display.variable} ${body.variable} ${mono.variable} min-h-screen bg-[#F3F9FE] font-[family-name:var(--font-body)] text-[#0A1F33] antialiased`}>
      <MotionProvider>{children}</MotionProvider>
    </div>
  );
}
