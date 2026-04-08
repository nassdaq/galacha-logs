/**
 * Galacha React Native SDK - Screen Recorder
 * Native screen capture via Expo Module (GalachaModule)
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
  data: string;
}

let nativeModule: {
  startScreenCapture: (config: ScreenCaptureConfig) => Promise<void>;
  stopScreenCapture: () => Promise<void>;
  setMaskViewTags: (tags: number[]) => void;
  setPrivacyMode: (enabled: boolean) => void;
} | null = null;

let nativeEmitter: { addListener: (name: string, cb: (e: NativeFrameEvent) => void) => { remove: () => void } } | null = null;

function loadNativeModule(): boolean {
  if (nativeModule) return true;
  try {
    const { requireNativeModule, EventEmitter } = require('expo-modules-core');
    const mod = requireNativeModule('GalachaModule');
    nativeModule = mod;
    nativeEmitter = new EventEmitter(mod);
    debugLog('GalachaModule loaded');
    return true;
  } catch (e) {
    warnLog('Screen capture not available. Event tracking still works.');
    return false;
  }
}

export function startScreenRecorder(
  buffer: EventBuffer,
  config: ScreenCaptureConfig,
): TeardownFn {
  if (!loadNativeModule() || !nativeModule) {
    return () => {};
  }

  debugLog('Starting screen recorder:', config);

  const subscription = nativeEmitter?.addListener('onScreenFrame', (event: NativeFrameEvent) => {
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
    subscription?.remove();
    nativeModule?.stopScreenCapture().catch(() => {});
    debugLog('Screen recorder stopped');
  };
}

export function setPrivacyMode(enabled: boolean): void {
  if (!loadNativeModule() || !nativeModule) return;
  nativeModule.setPrivacyMode(enabled);
}

export function setMaskViewTags(tags: number[]): void {
  if (!loadNativeModule() || !nativeModule) return;
  nativeModule.setMaskViewTags(tags);
}
