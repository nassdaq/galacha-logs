/**
 * Galacha React Native SDK - Utility Functions
 */

// Declare __DEV__ for TypeScript (React Native global)
declare const __DEV__: boolean | undefined;

/**
 * Generate a unique identifier (UUID v4)
 * Uses crypto.randomUUID when available, falls back to crypto.getRandomValues,
 * and finally Math.random as last resort.
 */
export function generateId(): string {
  // Prefer crypto.randomUUID (available in newer RN versions)
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }

  // Try crypto.getRandomValues (better entropy than Math.random)
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    // Set version (4) and variant (8, 9, A, or B)
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Fallback: manual UUID v4 generation with Math.random
  // Note: This is not cryptographically secure but provides functional UUIDs
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Get current timestamp in milliseconds
 */
export function now(): number {
  return Date.now();
}

/**
 * Throttle function execution to at most once per wait period
 */
export function throttle<T extends (...args: never[]) => void>(
  fn: T,
  wait: number
): T {
  let lastCall = 0;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<T> | null = null;

  const throttled = (...args: Parameters<T>) => {
    const elapsed = now() - lastCall;
    lastArgs = args;

    if (elapsed >= wait) {
      lastCall = now();
      fn(...args);
    } else if (!timeout) {
      timeout = setTimeout(() => {
        lastCall = now();
        timeout = null;
        if (lastArgs) {
          fn(...lastArgs);
        }
      }, wait - elapsed);
    }
  };

  return throttled as T;
}

/**
 * Safely stringify a value for logging
 */
export function safeStringify(value: unknown, maxLength = 1000): string {
  if (typeof value === 'string') {
    return value.length > maxLength ? value.slice(0, maxLength) + '...' : value;
  }

  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }

  try {
    const str = JSON.stringify(value);
    return str.length > maxLength ? str.slice(0, maxLength) + '...' : str;
  } catch {
    return String(value);
  }
}

/**
 * Truncate URL to prevent bloat
 */
export function truncateUrl(url: string, maxLength = 2000): string {
  return url.length > maxLength ? url.slice(0, maxLength) + '...' : url;
}

/**
 * Sleep for specified milliseconds
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Debug logging (only in development)
 */
export function debugLog(message: string, ...args: unknown[]): void {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.log(`[Galacha] ${message}`, ...args);
  }
}

/**
 * Warning logging
 */
export function warnLog(message: string, ...args: unknown[]): void {
  console.warn(`[Galacha] ${message}`, ...args);
}

/**
 * Validate and sanitize event name
 */
export function validateEventName(name: string, maxLength = 200): string | null {
  if (!name || typeof name !== 'string') {
    return null;
  }
  return name.length > maxLength ? name.slice(0, maxLength) : name;
}

/**
 * Sanitize event properties to prevent issues with circular refs or huge objects
 */
export function sanitizeProperties(
  properties: Record<string, unknown> | undefined,
  options: { maxDepth?: number; maxSize?: number } = {}
): Record<string, unknown> | undefined {
  if (!properties) return undefined;

  const { maxDepth = 5, maxSize = 10000 } = options;

  try {
    // Use JSON.stringify with a replacer to handle circular refs and limit depth
    let depth = 0;
    const seen = new WeakSet();

    const sanitized = JSON.parse(
      JSON.stringify(properties, (key, value) => {
        if (key === '') {
          depth = 0;
        }

        // Handle circular references
        if (typeof value === 'object' && value !== null) {
          if (seen.has(value)) {
            return '[Circular]';
          }
          seen.add(value);
        }

        // Limit depth
        if (depth > maxDepth) {
          return '[Max Depth]';
        }

        if (typeof value === 'object' && value !== null) {
          depth++;
        }

        return value;
      })
    );

    // Check size
    const size = JSON.stringify(sanitized).length;
    if (size > maxSize) {
      warnLog(`Properties exceed ${maxSize} bytes, truncating`);
      return { _truncated: true, _originalSize: size };
    }

    return sanitized;
  } catch {
    return { _error: 'Failed to sanitize properties' };
  }
}
