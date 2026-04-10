/**
 * Galacha React Native SDK - Touch Recorder
 * Tracks touch interactions and gestures
 */

import * as React from 'react';
import {
  View,
  GestureResponderEvent,
  PanResponder,
  PanResponderInstance,
  ViewStyle,
  StyleSheet,
  PanResponderGestureState,
  Dimensions,
} from 'react-native';
import { MobileEventType, TouchEvent, GestureEvent, TeardownFn } from '../types';
import { EventBuffer } from '../buffer';
import { now, throttle, debugLog } from '../utils';

// Normalize pageX/pageY (dp) to [0-1] relative to screen dimensions.
function normalizeTouch(pageX: number, pageY: number): { x: number; y: number } {
  const { width, height } = Dimensions.get('window');
  return {
    x: Math.max(0, Math.min(1, pageX / width)),
    y: Math.max(0, Math.min(1, pageY / height)),
  };
}

// Touch throttle interval (ms)
const TOUCH_THROTTLE_MS = 50;

// Gesture detection thresholds
const SWIPE_THRESHOLD = 50;
const SWIPE_VELOCITY_THRESHOLD = 0.3;
const LONG_PRESS_THRESHOLD = 500;

/**
 * Record a touch event
 */
function recordTouch(
  buffer: EventBuffer,
  action: TouchEvent['action'],
  pageX: number,
  pageY: number,
  target?: string
): void {
  const { x, y } = normalizeTouch(pageX, pageY);
  const event = {
    type: MobileEventType.Touch,
    timestamp: now(),
    action,
    x,
    y,
    normalized: true,
    target,
  } as unknown as TouchEvent;

  buffer.push(event);
}

/**
 * Record a gesture event
 */
function recordGesture(
  buffer: EventBuffer,
  gesture: GestureEvent['gesture'],
  direction?: GestureEvent['direction'],
  velocity?: number,
  scale?: number
): void {
  const event: GestureEvent = {
    type: MobileEventType.Gesture,
    timestamp: now(),
    gesture,
    direction,
    velocity,
    scale,
  };

  buffer.push(event);
  debugLog('Gesture:', gesture, direction, velocity);
}

/**
 * Detect swipe direction from gesture
 */
function detectSwipeDirection(
  dx: number,
  dy: number
): GestureEvent['direction'] | undefined {
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  if (absDx > absDy) {
    return dx > 0 ? 'right' : 'left';
  } else {
    return dy > 0 ? 'down' : 'up';
  }
}

/**
 * Touch capture component props
 */
interface TouchCaptureViewProps {
  children: React.ReactNode;
  buffer: EventBuffer;
  style?: ViewStyle;
  enabled?: boolean;
}

/**
 * Touch capture view component
 * Wraps children and captures all touch events
 */
export function TouchCaptureView({
  children,
  buffer,
  style,
  enabled = true,
}: TouchCaptureViewProps): React.ReactElement {
  const longPressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const startX = React.useRef<number>(0);
  const startY = React.useRef<number>(0);
  const enabledRef = React.useRef(enabled);

  // Keep enabledRef in sync with prop
  React.useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // Create throttled move handler once with useMemo
  const throttledRecordMove = React.useMemo(
    () =>
      throttle((x: number, y: number) => {
        recordTouch(buffer, 'move', x, y);
      }, TOUCH_THROTTLE_MS),
    [buffer]
  );

  // Create PanResponder with useMemo so it updates when buffer changes
  const panResponder = React.useMemo<PanResponderInstance>(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => enabledRef.current,
        onMoveShouldSetPanResponder: () => enabledRef.current,
        onPanResponderTerminationRequest: () => true,

        onPanResponderGrant: (evt: GestureResponderEvent) => {
          if (!enabledRef.current) return;

          const { pageX, pageY } = evt.nativeEvent;
          startX.current = pageX;
          startY.current = pageY;

          recordTouch(buffer, 'press', pageX, pageY);

          // Start long press detection
          longPressTimer.current = setTimeout(() => {
            recordTouch(buffer, 'long_press', pageX, pageY);
          }, LONG_PRESS_THRESHOLD);
        },

        onPanResponderMove: (evt: GestureResponderEvent) => {
          if (!enabledRef.current) return;

          const { pageX, pageY } = evt.nativeEvent;

          // Cancel long press on move
          if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
          }

          throttledRecordMove(pageX, pageY);
        },

        onPanResponderRelease: (
          evt: GestureResponderEvent,
          gestureState: PanResponderGestureState
        ) => {
          if (!enabledRef.current) return;

          // Clear long press timer
          if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
          }

          const { pageX, pageY } = evt.nativeEvent;
          const { dx, dy, vx, vy } = gestureState;

          recordTouch(buffer, 'release', pageX, pageY);

          // Detect swipe gesture
          const distance = Math.sqrt(dx * dx + dy * dy);
          const velocity = Math.sqrt(vx * vx + vy * vy);

          if (distance > SWIPE_THRESHOLD && velocity > SWIPE_VELOCITY_THRESHOLD) {
            const direction = detectSwipeDirection(dx, dy);
            recordGesture(buffer, 'swipe', direction, velocity);
          }
        },

        onPanResponderTerminate: () => {
          // Clear long press timer on terminate
          if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
          }
        },
      }),
    [buffer, throttledRecordMove]
  );

  return (
    <View style={[styles.container, style]} {...panResponder.panHandlers}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

/**
 * Create standalone touch recorder (without component)
 * For apps that can't use the TouchCaptureView wrapper
 */
export function createTouchHandlers(buffer: EventBuffer): {
  onTouchStart: (e: GestureResponderEvent) => void;
  onTouchMove: (e: GestureResponderEvent) => void;
  onTouchEnd: (e: GestureResponderEvent) => void;
} {
  const throttledMove = throttle((x: number, y: number) => {
    recordTouch(buffer, 'move', x, y);
  }, TOUCH_THROTTLE_MS);

  return {
    onTouchStart: (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      recordTouch(buffer, 'press', pageX, pageY);
    },
    onTouchMove: (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      throttledMove(pageX, pageY);
    },
    onTouchEnd: (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      recordTouch(buffer, 'release', pageX, pageY);
    },
  };
}

/**
 * Start touch recorder - returns teardown function
 * Note: Touch tracking requires using TouchCaptureView or createTouchHandlers
 * This function just logs that touch tracking is enabled
 */
export function startTouchRecorder(_buffer: EventBuffer): TeardownFn {
  debugLog('Touch recorder enabled - use TouchCaptureView or createTouchHandlers');

  return () => {
    debugLog('Touch recorder disabled');
  };
}
