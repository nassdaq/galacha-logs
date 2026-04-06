/**
 * Galacha React Native SDK - Navigation Recorder
 * Tracks screen views and navigation state changes
 * Integrates with React Navigation
 */

import { MobileEventType, ScreenViewEvent, NavigationStateChangeEvent, TeardownFn } from '../types';
import { EventBuffer } from '../buffer';
import { now, debugLog } from '../utils';

// Types for React Navigation (optional peer dependency)
interface NavigationState {
  routes: Array<{
    name: string;
    params?: Record<string, unknown>;
    state?: NavigationState;
  }>;
  index: number;
}

interface NavigationContainerRef {
  addListener: (
    event: string,
    callback: (e: { data: { state: NavigationState } }) => void
  ) => () => void;
  getCurrentRoute: () => { name: string; params?: Record<string, unknown> } | undefined;
}

/**
 * Get the current route name from navigation state (handles nested navigators)
 */
function getCurrentRouteName(state: NavigationState | undefined): string | undefined {
  if (!state) return undefined;

  const route = state.routes[state.index];
  if (!route) return undefined;

  // If route has nested state, recurse
  if (route.state) {
    return getCurrentRouteName(route.state);
  }

  return route.name;
}

/**
 * Get route params from navigation state
 */
function getCurrentRouteParams(
  state: NavigationState | undefined
): Record<string, unknown> | undefined {
  if (!state) return undefined;

  const route = state.routes[state.index];
  if (!route) return undefined;

  if (route.state) {
    return getCurrentRouteParams(route.state);
  }

  return route.params;
}

/**
 * Create navigation recorder for React Navigation
 * Call this with your navigation container ref
 */
export function createNavigationRecorder(
  buffer: EventBuffer
): {
  onNavigationReady: (ref: NavigationContainerRef) => void;
  onStateChange: (state: NavigationState | undefined) => void;
  stop: TeardownFn;
} {
  let unsubscribe: (() => void) | null = null;
  let lastScreenName: string | undefined;

  const recordScreenView = (
    screenName: string,
    params?: Record<string, unknown>
  ) => {
    // Deduplicate consecutive same-screen events
    if (screenName === lastScreenName) {
      return;
    }
    lastScreenName = screenName;

    const event: ScreenViewEvent = {
      type: MobileEventType.ScreenView,
      timestamp: now(),
      screenName,
      params,
    };

    buffer.push(event);
    debugLog('Screen view:', screenName, params);
  };

  const onStateChange = (state: NavigationState | undefined) => {
    const routeName = getCurrentRouteName(state);
    const routeParams = getCurrentRouteParams(state);

    if (routeName) {
      recordScreenView(routeName, routeParams);
    }

    // Also record full navigation state change
    if (state && routeName) {
      const navEvent: NavigationStateChangeEvent = {
        type: MobileEventType.NavigationStateChange,
        timestamp: now(),
        state,
        routeName,
      };
      buffer.push(navEvent);
    }
  };

  const onNavigationReady = (ref: NavigationContainerRef) => {
    // Record initial screen
    const currentRoute = ref.getCurrentRoute();
    if (currentRoute) {
      recordScreenView(currentRoute.name, currentRoute.params);
    }

    // Listen for navigation changes
    unsubscribe = ref.addListener('state', (e) => {
      onStateChange(e.data.state);
    });

    debugLog('Navigation recorder ready');
  };

  const stop: TeardownFn = () => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    debugLog('Navigation recorder stopped');
  };

  return {
    onNavigationReady,
    onStateChange,
    stop,
  };
}

/**
 * Manual screen tracking for non-React Navigation apps
 */
export function trackScreen(
  buffer: EventBuffer,
  screenName: string,
  params?: Record<string, unknown>
): void {
  const event: ScreenViewEvent = {
    type: MobileEventType.ScreenView,
    timestamp: now(),
    screenName,
    params,
  };

  buffer.push(event);
  debugLog('Manual screen view:', screenName);
}
