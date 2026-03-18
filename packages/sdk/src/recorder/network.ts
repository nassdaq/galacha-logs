import { CustomEventType, type NetworkRequestEvent, type TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now } from '../utils';

/**
 * Intercept fetch() and XMLHttpRequest to capture network request metadata.
 * Does NOT capture request/response bodies — only method, URL, status, duration.
 */
export function startNetworkRecorder(buffer: EventBuffer): TeardownFn {
  const teardowns: (() => void)[] = [];

  // ── Fetch interception ──
  const originalFetch = window.fetch;

  window.fetch = async function patchedFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const method = init?.method?.toUpperCase() ?? 'GET';
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const start = now();

    try {
      const response = await originalFetch.call(window, input, init);

      const event: NetworkRequestEvent = {
        type: CustomEventType.NetworkRequest,
        timestamp: start,
        method,
        url: truncateUrl(url),
        status: response.status,
        duration: now() - start,
        initiator: 'fetch',
      };
      buffer.push(event);

      return response;
    } catch (err) {
      const event: NetworkRequestEvent = {
        type: CustomEventType.NetworkRequest,
        timestamp: start,
        method,
        url: truncateUrl(url),
        status: 0,
        duration: now() - start,
        initiator: 'fetch',
      };
      buffer.push(event);
      throw err;
    }
  };

  teardowns.push(() => {
    window.fetch = originalFetch;
  });

  // ── XHR interception ──
  const XHR = XMLHttpRequest.prototype;
  const originalOpen = XHR.open;
  const originalSend = XHR.send;

  XHR.open = function patchedOpen(
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ): void {
    (this as XhrMeta).__galacha = {
      method: method.toUpperCase(),
      url: typeof url === 'string' ? url : url.href,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (originalOpen as any).call(this, method, url, ...rest);
  };

  XHR.send = function patchedSend(
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const meta = (this as XhrMeta).__galacha;
    if (!meta) return originalSend.call(this, body);

    const start = now();

    this.addEventListener('loadend', () => {
      const event: NetworkRequestEvent = {
        type: CustomEventType.NetworkRequest,
        timestamp: start,
        method: meta.method,
        url: truncateUrl(meta.url),
        status: this.status,
        duration: now() - start,
        initiator: 'xhr',
      };
      buffer.push(event);
    });

    return originalSend.call(this, body);
  };

  teardowns.push(() => {
    XHR.open = originalOpen;
    XHR.send = originalSend;
  });

  return () => {
    teardowns.forEach((fn) => fn());
  };
}

// ── Helpers ──

interface XhrMeta extends XMLHttpRequest {
  __galacha?: { method: string; url: string };
}

/** Truncate very long URLs to prevent bloating the payload */
function truncateUrl(url: string, max = 2000): string {
  return url.length > max ? url.slice(0, max) + '...' : url;
}
