import type { ReactNode } from 'react';
import { MotionProvider } from './motion';
import { Bricolage_Grotesque, Figtree, JetBrains_Mono } from 'next/font/google';

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display', axes: ['opsz', 'wdth'] });
const body = Figtree({ subsets: ['latin'], variable: '--font-body' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

// Draft palette (named so it can be tuned in one place):
//   Cloud #F3F9FE · Sky #BFE3FA · Horizon #1D9BF0 · Deep #0B3A5E · Ink #0A1F33 · Flag #F2A33A (complaints)
export default function LandingLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${display.variable} ${body.variable} ${mono.variable} min-h-screen bg-[#F3F9FE] font-[family-name:var(--font-body)] text-[#0A1F33] antialiased`}
    >
      <MotionProvider>{children}</MotionProvider>
    </div>
  );
}
