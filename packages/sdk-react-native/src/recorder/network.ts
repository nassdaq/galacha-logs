/**
 * Galacha React Native SDK - Network Recorder
 * Intercepts fetch requests to track network activity
 */

import { MobileEventType, NetworkRequestEvent, TeardownFn } from '../types';
import { EventBuffer } from '../buffer';
import { now, debugLog, truncateUrl } from '../utils';

// Store original fetch
let originalFetch: typeof fetch | null = null;

export function startNetworkRecorder(
  buffer: EventBuffer,
  apiUrl: string
): TeardownFn {
  // Only intercept if not already intercepted
  if (originalFetch) {
    debugLog('Network recorder already started');
    return () => {};
  }

  originalFetch = global.fetch;

  // Create intercepted fetch
  global.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const startTime = now();
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method || 'GET';

    // Skip recording our own API calls to prevent infinite loop
    if (url.includes(apiUrl)) {
      return originalFetch!(input, init);
    }

    try {
      const response = await originalFetch!(input, init);
      const duration = now() - startTime;

      const event: NetworkRequestEvent = {
        type: MobileEventType.NetworkRequest,
        timestamp: startTime,
        method: method.toUpperCase(),
        url: truncateUrl(url),
        status: response.status,
        duration,
      };

      buffer.push(event);
      debugLog('Network request:', method, url, response.status, `${duration}ms`);

      return response;
    } catch (error) {
      const duration = now() - startTime;

      // Record failed request
      const event: NetworkRequestEvent = {
        type: MobileEventType.NetworkRequest,
        timestamp: startTime,
        method: method.toUpperCase(),
        url: truncateUrl(url),
        status: 0, // 0 indicates network error
        duration,
      };

      buffer.push(event);
      debugLog('Network request failed:', method, url, `${duration}ms`);

      // Re-throw the error
      throw error;
    }
  };

  // Also intercept XMLHttpRequest if available
  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string,
    async?: boolean,
    username?: string | null,
    password?: string | null
  ) {
    const urlStr = url;

    // Skip our own API calls
    if (!urlStr.includes(apiUrl)) {
      // Store metadata on the XHR instance
      (this as XHRWithMeta).__galacha_method = method;
      (this as XHRWithMeta).__galacha_url = urlStr;
    }

    return originalXHROpen.call(
      this,
      method,
      url,
      async ?? true,
      username,
      password
    );
  };

  XMLHttpRequest.prototype.send = function (body?: XMLHttpRequestBodyInit | null) {
    const xhr = this as XHRWithMeta;

    if (xhr.__galacha_url) {
      const startTime = now();

      xhr.addEventListener('loadend', () => {
        const duration = now() - startTime;

        const event: NetworkRequestEvent = {
          type: MobileEventType.NetworkRequest,
          timestamp: startTime,
          method: (xhr.__galacha_method || 'GET').toUpperCase(),
          url: truncateUrl(xhr.__galacha_url!),
          status: xhr.status,
          duration,
        };

        buffer.push(event);
        debugLog(
          'XHR request:',
          xhr.__galacha_method,
          xhr.__galacha_url,
          xhr.status,
          `${duration}ms`
        );
      });
    }

    return originalXHRSend.call(this, body);
  };

  debugLog('Network recorder started');

  // Return teardown function
  return () => {
    if (originalFetch) {
      global.fetch = originalFetch;
      originalFetch = null;
    }

    XMLHttpRequest.prototype.open = originalXHROpen;
    XMLHttpRequest.prototype.send = originalXHRSend;

    debugLog('Network recorder stopped');
  };
}

// Extended XHR type with our metadata
interface XHRWithMeta extends XMLHttpRequest {
  __galacha_method?: string;
  __galacha_url?: string;
}

// Body init type
type XMLHttpRequestBodyInit = Blob | ArrayBuffer | ArrayBufferView | FormData | URLSearchParams | string;
