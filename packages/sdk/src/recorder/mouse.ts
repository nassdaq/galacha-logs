import { CustomEventType, type MouseClickDetailEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now, elementSelector } from '../utils';

/**
 * Track additional mouse click details beyond what rrweb records.
 * Captures the exact click coordinates and a CSS selector for the target.
 * Useful for heatmap generation and click analytics.
 */
export function startMouseRecorder(buffer: EventBuffer): TeardownFn {
  const handler = (e: MouseEvent) => {
    const target = e.target as Element | null;
    const event: MouseClickDetailEvent = {
      type: CustomEventType.MouseClick,
      timestamp: now(),
      x: e.clientX,
      y: e.clientY,
      target: target ? elementSelector(target) : 'unknown',
    };
    buffer.push(event);
  };

  document.addEventListener('click', handler, { capture: true, passive: true });

  return () => {
    document.removeEventListener('click', handler, { capture: true });
  };
}
