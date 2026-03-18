/**
 * Generate a random ID (UUID v4-like, no crypto dependency required).
 * Uses crypto.randomUUID when available, falls back to manual generation.
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for older browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** High-resolution timestamp in ms */
export function now(): number {
  return Date.now();
}

/**
 * Throttle a function to fire at most once every `wait` ms.
 */
export function throttle<T extends (...args: unknown[]) => void>(
  fn: T,
  wait: number,
): T {
  let lastCall = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const throttled = (...args: unknown[]) => {
    const remaining = wait - (now() - lastCall);
    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      lastCall = now();
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        lastCall = now();
        timer = null;
        fn(...args);
      }, remaining);
    }
  };

  return throttled as T;
}

/**
 * Safely serialize a DOM element to a short CSS-like selector string.
 */
export function elementSelector(el: Element): string {
  const tag = el.tagName?.toLowerCase() ?? 'unknown';
  const id = el.id ? `#${el.id}` : '';
  const classes = el.className && typeof el.className === 'string'
    ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
    : '';
  return `${tag}${id}${classes}`;
}

/** Clamp a byte-length estimate for a string */
export function byteLength(str: string): number {
  // Fast estimate — good enough for deciding whether to compress
  return new Blob([str]).size;
}
