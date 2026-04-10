/**
 * TouchCaptureView — captures touches WITHOUT blocking them
 * Uses onTouchStart/onTouchEnd which are passive (don't steal responder)
 */

import * as React from 'react';
import { View, ViewStyle, StyleSheet, GestureResponderEvent, Dimensions } from 'react-native';
import { MobileEventType } from '../types';
import { now } from '../utils';

let globalBuffer: { push: (event: unknown) => void } | null = null;

export function setGlobalBuffer(buf: { push: (event: unknown) => void } | null) {
  globalBuffer = buf;
}

// Normalize touch coordinates to [0-1] relative to screen dimensions.
// Device-independent — works at any scale without conversion on the player side.
function toNormalized(pageX: number, pageY: number): { x: number; y: number } {
  const { width, height } = Dimensions.get('window');
  return {
    x: Math.max(0, Math.min(1, pageX / width)),
    y: Math.max(0, Math.min(1, pageY / height)),
  };
}

interface Props {
  children: React.ReactNode;
  style?: ViewStyle;
}

export function GalachaTouchCaptureView({ children, style }: Props): React.ReactElement {
  const handleTouchStart = React.useCallback((e: GestureResponderEvent) => {
    if (!globalBuffer) return;
    const { pageX, pageY } = e.nativeEvent;
    const { x, y } = toNormalized(pageX, pageY);
    globalBuffer.push({
      type: MobileEventType.Touch,
      timestamp: now(),
      action: 'press',
      x, y,
      normalized: true,
    });
  }, []);

  const handleTouchEnd = React.useCallback((e: GestureResponderEvent) => {
    if (!globalBuffer) return;
    const { pageX, pageY } = e.nativeEvent;
    const { x, y } = toNormalized(pageX, pageY);
    globalBuffer.push({
      type: MobileEventType.Touch,
      timestamp: now(),
      action: 'release',
      x, y,
      normalized: true,
    });
  }, []);

  return (
    <View
      style={[styles.container, style]}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
