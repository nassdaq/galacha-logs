/**
 * Galacha React Native SDK - Screen Recorder
 * Supports two modes:
 *  - 'pixel': native screenshots via PixelCopy (JPEG/PNG frames)
 *  - 'semantic': native view tree serialization (JSON diffs, like rrweb)
 */

import {
  MobileEventType,
  ScreenSnapshotEvent,
  ScreenDiffEvent,
  TeardownFn,
} from '../types';
import type { EventBuffer } from '../buffer';
import { debugLog, warnLog, now } from '../utils';

interface ScreenCaptureConfig {
  fps: number;
  quality: number;
  scale: number;
  maskTextInputs: boolean;
  mode?: string; // 'pixel' | 'semantic'
}

interface NativeFrameEvent {
  type: 'screen_snapshot' | 'screen_diff';
  timestamp: number;
  x: number; y: number;
  width: number; height: number;
  format: 'jpeg' | 'png';
  data: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NativeViewTreeEvent = Record<string, any>;

let nativeModule: {
  startScreenCapture: (config: Record<string, unknown>) => Promise<void>;
  stopScreenCapture: () => Promise<void>;
  startTouchCapture: () => void;
  stopTouchCapture: () => void;
  setMaskViewTags: (tags: number[]) => void;
  setPrivacyMode: (enabled: boolean) => void;
} | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let nativeEmitter: { addListener: (name: string, cb: (e: any) => void) => { remove: () => void } } | null = null;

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

  const mode = config.mode || 'pixel';
  debugLog('Starting screen recorder:', mode, config);

  const subscriptions: Array<{ remove: () => void }> = [];

  // Listen for pixel frames
  if (mode === 'pixel') {
    const sub = nativeEmitter?.addListener('onScreenFrame', (event: NativeFrameEvent) => {
      if (event.type === 'screen_snapshot') {
        buffer.push({
          type: MobileEventType.ScreenSnapshot,
          timestamp: event.timestamp,
          width: event.width, height: event.height,
          scale: 1, format: event.format, data: event.data,
        } as ScreenSnapshotEvent);
      } else {
        buffer.push({
          type: MobileEventType.ScreenDiff,
          timestamp: event.timestamp,
          x: event.x, y: event.y,
          width: event.width, height: event.height,
          format: event.format, data: event.data,
        } as ScreenDiffEvent);
      }
    });
    if (sub) subscriptions.push(sub);
  }

  // Listen for view tree events
  if (mode === 'semantic') {
    const sub = nativeEmitter?.addListener('onViewTree', (event: NativeViewTreeEvent) => {
      // Send as-is — the dashboard reconstructs the UI from the tree
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      buffer.push({ ...event, type: event.type || 'view_tree_snapshot', timestamp: event.timestamp || now() } as any);
    });
    if (sub) subscriptions.push(sub);
  }

  // Listen for native touches (captured at Activity level, never blocks gestures).
  // Actions: 'press' | 'move' | 'release' — 'move' is throttled to ~30Hz natively
  // so we can replay smooth scroll/drag trails without flooding the buffer.
  const touchSub = nativeEmitter?.addListener('onNativeTouch', (event: { action: string; x: number; y: number; normalized?: boolean; timestamp: number }) => {
    buffer.push({
      type: 'touch' as unknown as MobileEventType,
      timestamp: event.timestamp,
      action: event.action,
      x: event.x,
      y: event.y,
      normalized: event.normalized === true,
    } as unknown as ScreenSnapshotEvent);
  });
  if (touchSub) subscriptions.push(touchSub);

  // Start native touch observer
  try { nativeModule.startTouchCapture(); } catch (e) { debugLog('Touch capture failed:', e); }

  // Start native capture with mode
  nativeModule.startScreenCapture({
    fps: config.fps,
    quality: config.quality * 100, // native expects 0-100
    scale: config.scale,
    maskTextInputs: config.maskTextInputs,
    mode,
  }).catch((err: Error) => {
    warnLog('Failed to start screen capture:', err.message);
  });

  return () => {
    subscriptions.forEach(s => s.remove());
    nativeModule?.stopScreenCapture().catch(() => {});
    try { nativeModule?.stopTouchCapture(); } catch (_) {}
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
