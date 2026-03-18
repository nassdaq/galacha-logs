import { CustomEventType, type JsErrorEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

/**
 * Capture unhandled JS errors and unhandled promise rejections.
 */
export function startErrorRecorder(buffer: EventBuffer): TeardownFn {
  const onError = (e: ErrorEvent) => {
    const event: JsErrorEvent = {
      type: CustomEventType.JsError,
      timestamp: now(),
      message: e.message || 'Unknown error',
      source: e.filename,
      lineno: e.lineno,
      colno: e.colno,
      stack: e.error?.stack,
    };
    buffer.push(event);
  };

  const onRejection = (e: PromiseRejectionEvent) => {
    const reason = e.reason;
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';

    const event: JsErrorEvent = {
      type: CustomEventType.JsError,
      timestamp: now(),
      message,
      stack: reason instanceof Error ? reason.stack : undefined,
    };
    buffer.push(event);
  };

  // Use capture phase to catch errors before other handlers can swallow them
  window.addEventListener('error', onError, true);
  window.addEventListener('unhandledrejection', onRejection, true);

  return () => {
    window.removeEventListener('error', onError, true);
    window.removeEventListener('unhandledrejection', onRejection, true);
  };
}
