import { CustomEventType, type PerformanceEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

/**
 * Capture Core Web Vitals and performance metrics:
 * - LCP (Largest Contentful Paint)
 * - FID (First Input Delay)
 * - CLS (Cumulative Layout Shift)
 * - FCP (First Contentful Paint)
 * - TTFB (Time to First Byte)
 */
export function startPerformanceRecorder(buffer: EventBuffer): TeardownFn {
  const metrics: Partial<PerformanceEvent> = {
    type: CustomEventType.Performance,
  };

  let hasSentMetrics = false;
  const observers: PerformanceObserver[] = [];

  function sendMetrics() {
    if (hasSentMetrics) return;
    // Only send if we have at least one metric
    if (metrics.lcp || metrics.fid || metrics.cls || metrics.fcp || metrics.ttfb) {
      hasSentMetrics = true;
      buffer.push({
        ...metrics,
        timestamp: now(),
      } as PerformanceEvent);
    }
  }

  // Get navigation timing metrics
  function getNavigationTiming() {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav) {
      metrics.ttfb = Math.round(nav.responseStart - nav.requestStart);
      metrics.domLoad = Math.round(nav.domContentLoadedEventEnd - nav.fetchStart);
      metrics.windowLoad = Math.round(nav.loadEventEnd - nav.fetchStart);
    }
  }

  // LCP Observer
  try {
    const lcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const lastEntry = entries[entries.length - 1] as PerformanceEntry & { startTime: number };
      if (lastEntry) {
        metrics.lcp = Math.round(lastEntry.startTime);
      }
    });
    lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
    observers.push(lcpObserver);
  } catch {
    // LCP not supported
  }

  // FID Observer
  try {
    const fidObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const firstEntry = entries[0] as PerformanceEntry & { processingStart: number; startTime: number };
      if (firstEntry) {
        metrics.fid = Math.round(firstEntry.processingStart - firstEntry.startTime);
      }
    });
    fidObserver.observe({ type: 'first-input', buffered: true });
    observers.push(fidObserver);
  } catch {
    // FID not supported
  }

  // CLS Observer
  try {
    let clsValue = 0;
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { hadRecentInput: boolean; value: number })[]) {
        if (!entry.hadRecentInput) {
          clsValue += entry.value;
        }
      }
      metrics.cls = Math.round(clsValue * 1000) / 1000; // Round to 3 decimals
    });
    clsObserver.observe({ type: 'layout-shift', buffered: true });
    observers.push(clsObserver);
  } catch {
    // CLS not supported
  }

  // FCP from paint timing
  try {
    const fcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const fcp = entries.find(e => e.name === 'first-contentful-paint');
      if (fcp) {
        metrics.fcp = Math.round(fcp.startTime);
      }
    });
    fcpObserver.observe({ type: 'paint', buffered: true });
    observers.push(fcpObserver);
  } catch {
    // Paint timing not supported
  }

  // Collect navigation timing after load
  if (document.readyState === 'complete') {
    getNavigationTiming();
  } else {
    window.addEventListener('load', () => {
      setTimeout(getNavigationTiming, 0);
    }, { once: true });
  }

  // Send metrics after page has been visible for a bit (to capture LCP accurately)
  const sendTimeout = setTimeout(() => {
    sendMetrics();
  }, 5000);

  // Also send on visibility hidden (user leaving)
  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      sendMetrics();
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    clearTimeout(sendTimeout);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    observers.forEach(obs => obs.disconnect());
    sendMetrics(); // Send any remaining metrics
  };
}
