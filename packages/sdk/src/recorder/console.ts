import { CustomEventType, type ConsoleLogEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

type ConsoleLevel = 'log' | 'warn' | 'error' | 'info' | 'debug';

const LEVELS: ConsoleLevel[] = ['log', 'warn', 'error', 'info', 'debug'];

/**
 * Intercept console.log/warn/error/info/debug and emit events.
 * Original console methods are preserved and called after capture.
 */
export function startConsoleRecorder(buffer: EventBuffer): TeardownFn {
  const originals: Record<ConsoleLevel, (...args: unknown[]) => void> = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
  };

  for (const level of LEVELS) {
    console[level] = function (...args: unknown[]) {
      // Skip our own SDK debug messages to avoid infinite loops
      const firstArg = typeof args[0] === 'string' ? args[0] : '';
      if (firstArg.startsWith('[Galacha]')) {
        originals[level].apply(console, args);
        return;
      }

      const event: ConsoleLogEvent = {
        type: CustomEventType.ConsoleLog,
        timestamp: now(),
        level,
        message: args.map(safeStringify).join(' '),
      };
      buffer.push(event);

      // Call the original console method
      originals[level].apply(console, args);
    };
  }

  return () => {
    for (const level of LEVELS) {
      console[level] = originals[level];
    }
  };
}

function safeStringify(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val instanceof Error) return `${val.name}: ${val.message}`;
  try {
    const str = JSON.stringify(val, null, 0);
    // Truncate large values
    return str && str.length > 1000 ? str.slice(0, 1000) + '...' : (str ?? String(val));
  } catch {
    return String(val);
  }
}
