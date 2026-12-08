import type { ReactNode } from 'react';
import { AnimatePresence, domAnimation, LazyMotion, useIsPresent, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';

function AnimatedOverlay({ children }: { children: ReactNode }) {
  const isPresent = useIsPresent();
  const reduceMotion = useReducedMotion();

  return (
    <m.div
      className="fixed inset-0 z-50"
      data-overlay-closing={!isPresent || undefined}
      inert={!isPresent}
      initial={{ opacity: reduceMotion ? 1 : 0 }}
      animate={{ opacity: 1, transition: { duration: reduceMotion ? 0 : 0.18 } }}
      exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : 0.15 } }}
    >
      {children}
    </m.div>
  );
}

export function OverlayMotion({ children, open = true }: { children: ReactNode; open?: boolean }) {
  return (
    <LazyMotion features={domAnimation}>
      <AnimatePresence>
        {open && children && <AnimatedOverlay key="overlay">{children}</AnimatedOverlay>}
      </AnimatePresence>
    </LazyMotion>
  );
}
