import { CustomEventType, type RageClickEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

/**
 * Detect rage clicks (rapid repeated clicks in same area)
 * Indicates user frustration or UI issues
 */
export function startRageClickRecorder(buffer: EventBuffer): TeardownFn {
  const CLICK_THRESHOLD = 3; // Minimum clicks to count as rage
  const TIME_WINDOW = 1000; // 1 second window
  const DISTANCE_THRESHOLD = 30; // pixels - clicks must be within this radius

  const recentClicks: { x: number; y: number; time: number; target: string }[] = [];

  function getTargetSelector(el: Element): string {
    if (el.id) return `#${el.id}`;
    if (el.className && typeof el.className === 'string') {
      const classes = el.className.split(' ').filter(c => c).slice(0, 2).join('.');
      if (classes) return `${el.tagName.toLowerCase()}.${classes}`;
    }
    return el.tagName.toLowerCase();
  }

  function handleClick(e: MouseEvent) {
    const currentTime = now();
    const target = e.target as Element;

    recentClicks.push({
      x: e.clientX,
      y: e.clientY,
      time: currentTime,
      target: getTargetSelector(target),
    });

    // Remove old clicks outside time window
    while (recentClicks.length > 0 && currentTime - recentClicks[0].time > TIME_WINDOW) {
      recentClicks.shift();
    }

    // Check for rage click pattern
    if (recentClicks.length >= CLICK_THRESHOLD) {
      // Check if clicks are clustered (within distance threshold)
      const avgX = recentClicks.reduce((sum, c) => sum + c.x, 0) / recentClicks.length;
      const avgY = recentClicks.reduce((sum, c) => sum + c.y, 0) / recentClicks.length;

      const allClustered = recentClicks.every(c => {
        const dist = Math.sqrt(Math.pow(c.x - avgX, 2) + Math.pow(c.y - avgY, 2));
        return dist <= DISTANCE_THRESHOLD;
      });

      if (allClustered) {
        const event: RageClickEvent = {
          type: CustomEventType.RageClick,
          timestamp: currentTime,
          x: Math.round(avgX),
          y: Math.round(avgY),
          clicks: recentClicks.length,
          target: recentClicks[recentClicks.length - 1].target,
        };
        buffer.push(event);

        // Clear to avoid duplicate events
        recentClicks.length = 0;
      }
    }
  }

  document.addEventListener('click', handleClick, true);

  return () => {
    document.removeEventListener('click', handleClick, true);
  };
}
