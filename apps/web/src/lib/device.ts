export function isPhoneLike(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
}
