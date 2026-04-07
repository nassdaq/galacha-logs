import { CustomEventType, type ScrollDepthEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

/**
 * Track scroll depth milestones (25%, 50%, 75%, 100%)
 */
export function startScrollRecorder(buffer: EventBuffer): TeardownFn {
  const reachedMilestones = new Set<25 | 50 | 75 | 100>();
  let currentUrl = window.location.href;

  function getScrollPercent(): number {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (scrollHeight <= 0) return 100;
    return Math.round((scrollTop / scrollHeight) * 100);
  }

  function checkMilestones() {
    const percent = getScrollPercent();
    const milestones: (25 | 50 | 75 | 100)[] = [25, 50, 75, 100];

    for (const milestone of milestones) {
      if (percent >= milestone && !reachedMilestones.has(milestone)) {
        reachedMilestones.add(milestone);

        const event: ScrollDepthEvent = {
          type: CustomEventType.ScrollDepth,
          timestamp: now(),
          depth: milestone,
          url: currentUrl,
          scrollY: window.scrollY,
          maxScrollY: document.documentElement.scrollHeight - window.innerHeight,
        };
        buffer.push(event);
      }
    }
  }

  // Reset milestones on navigation
  function handleNavigation() {
    if (window.location.href !== currentUrl) {
      currentUrl = window.location.href;
      reachedMilestones.clear();
      // Check initial scroll position on new page
      setTimeout(checkMilestones, 100);
    }
  }

  // Throttled scroll handler
  let scrollTimeout: ReturnType<typeof setTimeout> | null = null;
  function onScroll() {
    if (scrollTimeout) return;
    scrollTimeout = setTimeout(() => {
      scrollTimeout = null;
      checkMilestones();
    }, 150);
  }

  // Listen for scroll events
  window.addEventListener('scroll', onScroll, { passive: true });

  // Listen for popstate (back/forward navigation)
  window.addEventListener('popstate', handleNavigation);

  // Check initial scroll position
  setTimeout(checkMilestones, 500);

  return () => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('popstate', handleNavigation);
    if (scrollTimeout) clearTimeout(scrollTimeout);
  };
}
