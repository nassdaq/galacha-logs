/**
 * Galacha React Native SDK - App Lifecycle Recorder
 * Tracks app state changes (foreground/background)
 */

import { AppState, AppStateStatus } from 'react-native';
import { MobileEventType, AppStateChangeEvent, TeardownFn } from '../types';
import { EventBuffer } from '../buffer';
import { now, debugLog } from '../utils';

export function startLifecycleRecorder(buffer: EventBuffer): TeardownFn {
  let previousState = AppState.currentState;

  const handleAppStateChange = (nextState: AppStateStatus) => {
    debugLog('App state changed:', previousState, '->', nextState);

    const event: AppStateChangeEvent = {
      type: MobileEventType.AppStateChange,
      timestamp: now(),
      state: nextState,
      previousState: previousState as string,
    };

    buffer.push(event);

    // Flush immediately when going to background
    if (nextState === 'background' || nextState === 'inactive') {
      debugLog('App going to background, flushing events');
      buffer.flushImmediate().catch(() => {});
    }

    previousState = nextState;
  };

  // Subscribe to app state changes
  const subscription = AppState.addEventListener('change', handleAppStateChange);

  debugLog('Lifecycle recorder started');

  // Return teardown function
  return () => {
    subscription.remove();
    debugLog('Lifecycle recorder stopped');
  };
}
