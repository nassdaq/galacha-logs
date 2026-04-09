/**
 * TouchCaptureView — captures touches WITHOUT blocking them
 * Uses onTouchStart/onTouchEnd which are passive (don't steal responder)
 */

import * as React from 'react';
import { View, ViewStyle, StyleSheet, GestureResponderEvent, Dimensions, StatusBar, Platform } from 'react-native';
import { MobileEventType } from '../types';
import { now } from '../utils';

let globalBuffer: { push: (event: unknown) => void } | null = null;

export function setGlobalBuffer(buf: { push: (event: unknown) => void } | null) {
  globalBuffer = buf;
}

// Convert dp touch coords to pixel coords matching the captured frame
function toPixel(dpX: number, dpY: number): { x: number; y: number } {
  const density = Dimensions.get('screen').scale;
  return {
    x: Math.round(dpX * density),
    y: Math.round(dpY * density),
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
    const { x, y } = toPixel(pageX, pageY);
    globalBuffer.push({
      type: MobileEventType.Touch,
      timestamp: now(),
      action: 'press',
      x, y,
    });
  }, []);

  const handleTouchEnd = React.useCallback((e: GestureResponderEvent) => {
    if (!globalBuffer) return;
    const { pageX, pageY } = e.nativeEvent;
    const { x, y } = toPixel(pageX, pageY);
    globalBuffer.push({
      type: MobileEventType.Touch,
      timestamp: now(),
      action: 'release',
      x, y,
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
