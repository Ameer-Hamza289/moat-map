'use client';
// Shared scroll motion for the landing page: one reveal, used everywhere, once per element.
import { useRef, type ReactNode } from 'react';
import { MotionConfig, motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Respect the OS reduced-motion setting for every motion component below. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** Fade up once when scrolled into view. */
export function Reveal({ children, delay = 0, y = 16, className }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.6, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** A bar that fills to `value` (0–1) once in view. */
export function Bar({ value, delay = 0, className }: { value: number; delay?: number; className?: string }) {
  return (
    <motion.span
      className={`block h-full origin-left rounded-full ${className ?? ''}`}
      initial={{ scaleX: 0 }}
      whileInView={{ scaleX: value }}
      viewport={{ once: true, amount: 0.6 }}
      transition={{ duration: 0.9, ease: EASE, delay }}
    />
  );
}

function Word({ w, i, n, p }: { w: string; i: number; n: number; p: MotionValue<number> }) {
  const opacity = useTransform(p, [i / n, (i + 1) / n], [0.18, 1]);
  return <motion.span style={{ opacity }}>{w} </motion.span>;
}

/** Long statement whose words darken one by one as it scrolls through the viewport. */
export function ScrollDarken({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'end 45%'] });
  const reduce = useReducedMotion();
  const words = text.split(' ');
  if (reduce) return <p ref={ref} className={className}>{text}</p>;
  return (
    <p ref={ref} className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{words.map((w, i) => <Word key={i} w={w} i={i} n={words.length} p={scrollYProgress} />)}</span>
    </p>
  );
}
