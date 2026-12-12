import './globals.css';
import type { ReactNode } from 'react';
import { APP_NAME, APP_TAGLINE } from '@/lib/config';
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata = { title: APP_NAME, description: APP_TAGLINE };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)} suppressHydrationWarning /* extensions like Grammarly add attributes here */>
      <body><TooltipProvider>{children}</TooltipProvider></body>
    </html>
  );
}
