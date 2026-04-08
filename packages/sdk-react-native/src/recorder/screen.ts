/**
 * Galacha React Native SDK - Screen Recorder
 * Bridges to native Expo Module for pixel-perfect screen capture
 */

import {
  MobileEventType,
  ScreenSnapshotEvent,
  ScreenDiffEvent,
  TeardownFn,
} from '../types';
import type { EventBuffer } from '../buffer';
import { debugLog, warnLog } from '../utils';

interface ScreenCaptureConfig {
  fps: number;
  quality: number;
  scale: number;
  maskTextInputs: boolean;
}

interface NativeFrameEvent {
  type: 'screen_snapshot' | 'screen_diff';
  timestamp: number;
  x: number;
  y: number;
  width: number;
  height: number;
  format: 'jpeg' | 'png';
  data: string; // base64
}

// Lazy-load native module to avoid crash when unavailable
let nativeModule: {
  startScreenCapture: (config: ScreenCaptureConfig) => Promise<void>;
  stopScreenCapture: () => Promise<void>;
  setMaskViewTags: (tags: number[]) => void;
  setPrivacyMode: (enabled: boolean) => void;
  addListener: (name: string) => void;
  removeListeners: (count: number) => void;
} | null = null;

let eventEmitter: {
  addListener: (name: string, cb: (event: NativeFrameEvent) => void) => { remove: () => void };
} | null = null;

function loadNativeModule(): boolean {
  if (nativeModule) return true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { requireNativeModule } = require('expo-modules-core');
    nativeModule = requireNativeModule('GalachaModule');

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { EventEmitter: ExpoEventEmitter } = require('expo-modules-core');
    eventEmitter = new ExpoEventEmitter(nativeModule);
    return true;
  } catch {
    warnLog('Native screen capture module not available. Screen recording disabled. Install expo-modules-core and rebuild.');
    return false;
  }
}

export function startScreenRecorder(
  buffer: EventBuffer,
  config: ScreenCaptureConfig,
): TeardownFn {
  if (!loadNativeModule() || !nativeModule || !eventEmitter) {
    return () => {}; // no-op teardown
  }

  debugLog('Starting screen recorder:', config);

  const subscription = eventEmitter.addListener('onScreenFrame', (event: NativeFrameEvent) => {
    if (event.type === 'screen_snapshot') {
      const evt: ScreenSnapshotEvent = {
        type: MobileEventType.ScreenSnapshot,
        timestamp: event.timestamp,
        width: event.width,
        height: event.height,
        scale: 1,
        format: event.format,
        data: event.data,
      };
      buffer.push(evt);
    } else {
      const evt: ScreenDiffEvent = {
        type: MobileEventType.ScreenDiff,
        timestamp: event.timestamp,
        x: event.x,
        y: event.y,
        width: event.width,
        height: event.height,
        format: event.format,
        data: event.data,
      };
      buffer.push(evt);
    }
  });

  nativeModule.startScreenCapture(config).catch((err: Error) => {
    warnLog('Failed to start screen capture:', err.message);
  });

  return () => {
    subscription.remove();
    nativeModule?.stopScreenCapture().catch(() => {});
    debugLog('Screen recorder stopped');
  };
}

/** Pause/resume screen capture for privacy-sensitive screens */
export function setPrivacyMode(enabled: boolean): void {
  if (!loadNativeModule() || !nativeModule) return;
  nativeModule.setPrivacyMode(enabled);
}

/** Set native view tags to mask in screen capture */
export function setMaskViewTags(tags: number[]): void {
  if (!loadNativeModule() || !nativeModule) return;
  nativeModule.setMaskViewTags(tags);
}
