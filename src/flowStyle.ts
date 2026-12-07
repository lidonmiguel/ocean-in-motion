import { useSyncExternalStore } from 'react';

/** Particle colours: light where the sea warms, a pale blue where it cools. */
export const FLOW_COLORS = {
  warming: 'rgb(238 242 245)',
  cooling: 'rgb(150 200 255)'
};

const motionQuery = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (onChange: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia(motionQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
/** True when the reader asked for reduced motion (or it cannot be known). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => (window.matchMedia ? window.matchMedia(motionQuery).matches : true),
    () => true
  );
}
