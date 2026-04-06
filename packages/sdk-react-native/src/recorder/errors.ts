/**
 * Galacha React Native SDK - Error Recorder
 * Captures JS errors and unhandled promise rejections
 */

import { MobileEventType, JsErrorEvent, TeardownFn } from '../types';
import { EventBuffer } from '../buffer';
import { now, debugLog, safeStringify } from '../utils';

// Type for React Native's ErrorUtils
interface ErrorHandlerCallback {
  (error: Error, isFatal?: boolean): void;
}

interface ErrorUtilsType {
  getGlobalHandler(): ErrorHandlerCallback | undefined;
  setGlobalHandler(handler: ErrorHandlerCallback): void;
}

// Store original handlers
let originalErrorHandler: ErrorHandlerCallback | undefined;

export function startErrorRecorder(buffer: EventBuffer): TeardownFn {
  // Capture unhandled JS errors using React Native's ErrorUtils
  const globalAny = global as unknown as { ErrorUtils?: ErrorUtilsType };
  const ErrorUtils = globalAny.ErrorUtils;

  if (ErrorUtils) {
    originalErrorHandler = ErrorUtils.getGlobalHandler();

    ErrorUtils.setGlobalHandler((error: Error, isFatal?: boolean) => {
      debugLog('Captured error:', error.message, 'fatal:', isFatal);

      const event: JsErrorEvent = {
        type: MobileEventType.JsError,
        timestamp: now(),
        message: error.message || 'Unknown error',
        source: error.name,
        stack: error.stack,
      };

      buffer.push(event);

      // If fatal, flush immediately
      if (isFatal) {
        buffer.flushImmediate().catch(() => {});
      }

      // Call original handler
      if (originalErrorHandler) {
        originalErrorHandler(error, isFatal);
      }
    });
  }

  // Capture unhandled promise rejections
  interface PromiseRejectionEventLike {
    reason: unknown;
  }

  const handleRejection = (event: PromiseRejectionEventLike) => {
    const reason = event.reason;
    let message: string;
    let stack: string | undefined;

    if (reason instanceof Error) {
      message = reason.message;
      stack = reason.stack;
    } else {
      message = safeStringify(reason);
    }

    debugLog('Captured unhandled rejection:', message);

    const errorEvent: JsErrorEvent = {
      type: MobileEventType.JsError,
      timestamp: now(),
      message: `Unhandled Promise Rejection: ${message}`,
      stack,
    };

    buffer.push(errorEvent);
  };

  // Add rejection handler if available
  const globalWithEvents = global as unknown as {
    addEventListener?: (type: string, handler: (e: unknown) => void) => void;
    removeEventListener?: (type: string, handler: (e: unknown) => void) => void;
  };

  if (typeof globalWithEvents.addEventListener === 'function') {
    globalWithEvents.addEventListener('unhandledrejection', handleRejection as (e: unknown) => void);
  }

  debugLog('Error recorder started');

  // Return teardown function
  return () => {
    // Restore original error handler
    if (ErrorUtils && originalErrorHandler) {
      ErrorUtils.setGlobalHandler(originalErrorHandler);
    }

    // Remove rejection handler
    if (typeof globalWithEvents.removeEventListener === 'function') {
      globalWithEvents.removeEventListener('unhandledrejection', handleRejection as (e: unknown) => void);
    }

    debugLog('Error recorder stopped');
  };
}
