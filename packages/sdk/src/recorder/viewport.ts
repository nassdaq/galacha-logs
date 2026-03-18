import {
  CustomEventType,
  type ViewportResizeEvent,
  type VisibilityChangeEvent,
  type TeardownFn,
} from '../types';
import type { EventBuffer } from '../buffer';
import { now, throttle } from '../utils';

/**
 * Track viewport resize events and document visibility changes.
 */
export function startViewportRecorder(buffer: EventBuffer): TeardownFn {
  // ── Resize (throttled to 1 event per 500ms) ──
  const onResize = throttle(() => {
    const event: ViewportResizeEvent = {
      type: CustomEventType.ViewportResize,
      timestamp: now(),
      width: window.innerWidth,
      height: window.innerHeight,
    };
    buffer.push(event);
  }, 500);

  // ── Visibility change ──
  const onVisibility = () => {
    const event: VisibilityChangeEvent = {
      type: CustomEventType.VisibilityChange,
      timestamp: now(),
      state: document.visibilityState,
    };
    buffer.push(event);

    // Flush when page goes hidden (user might be leaving)
    if (document.visibilityState === 'hidden') {
      buffer.flushBeacon();
    }
  };

  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
