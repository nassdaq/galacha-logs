import { CustomEventType, type JsErrorEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

/**
 * Capture unhandled JS errors and unhandled promise rejections.
 *
 * Extracts as much detail as possible from both native ErrorEvent and
 * cross-origin "Script error" events. Cross-origin scripts trigger
 * browser sanitisation (message → "Script error.", no stack) — we keep
 * that as-is because it's useful signal ("you have cross-origin scripts
 * throwing") rather than downgrading to "Unknown error".
 */
export function startErrorRecorder(buffer: EventBuffer): TeardownFn {
  const onError = (e: ErrorEvent) => {
    // Priority: e.error.message → e.message → "Script error" → fallback.
    // e.error is the actual thrown Error object (null for cross-origin).
    const err = e.error;
    const message =
      (err instanceof Error && err.message) ||
      e.message ||
      (typeof err === 'string' ? err : '') ||
      'Script error';

    // Stack: prefer the Error object's stack, then synthesise from event fields.
    let stack: string | undefined;
    if (err instanceof Error && err.stack) {
      stack = err.stack;
    } else if (e.filename) {
      stack = `at ${e.filename}:${e.lineno || 0}:${e.colno || 0}`;
    }

    // Source: prefer Error.fileName (FF), then ErrorEvent.filename.
    const source =
      (err as { fileName?: string })?.fileName ||
      e.filename ||
      undefined;

    const event: JsErrorEvent = {
      type: CustomEventType.JsError,
      timestamp: now(),
      message,
      source,
      lineno: e.lineno || (err as { lineNumber?: number })?.lineNumber,
      colno: e.colno || (err as { columnNumber?: number })?.columnNumber,
      stack,
    };
    buffer.push(event);
  };

  const onRejection = (e: PromiseRejectionEvent) => {
    const reason = e.reason;

    let message: string;
    let stack: string | undefined;

    if (reason instanceof Error) {
      message = reason.message || reason.name || 'Error';
      stack = reason.stack;
    } else if (typeof reason === 'string') {
      message = reason;
    } else if (reason && typeof reason === 'object') {
      // Common pattern: throw { code: 500, message: "timeout" }
      message =
        (reason as { message?: string }).message ||
        (reason as { error?: string }).error ||
        (reason as { msg?: string }).msg ||
        tryStringify(reason);
    } else if (reason !== undefined && reason !== null) {
      message = String(reason);
    } else {
      message = 'Unhandled promise rejection (no reason)';
    }

    const event: JsErrorEvent = {
      type: CustomEventType.JsError,
      timestamp: now(),
      message,
      stack,
    };
    buffer.push(event);
  };

  // Capture phase — catch errors before other handlers can swallow them.
  window.addEventListener('error', onError, true);
  window.addEventListener('unhandledrejection', onRejection, true);

  return () => {
    window.removeEventListener('error', onError, true);
    window.removeEventListener('unhandledrejection', onRejection, true);
  };
}

/** Safe JSON.stringify with depth limit — avoids circular refs. */
function tryStringify(obj: unknown): string {
  try {
    const s = JSON.stringify(obj);
    return s.length > 200 ? s.slice(0, 200) + '…' : s;
  } catch {
    return String(obj);
  }
}
