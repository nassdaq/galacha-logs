/**
 * Galacha React Native SDK - Device Metrics Recorder
 * Periodically captures CPU, memory, battery, network, and FPS data.
 */

import { Platform } from 'react-native';
import { MobileEventType, DeviceMetricsEvent, TeardownFn } from '../types';
import type { EventBuffer } from '../buffer';
import { now, debugLog } from '../utils';

const METRICS_INTERVAL_MS = 10_000; // every 10 seconds

// FPS tracking via requestAnimationFrame
let frameCount = 0;
let lastFpsTime = 0;
let currentFps = 60;
let rafId: number | null = null;

function trackFps() {
  frameCount++;
  const t = performance.now();
  if (t - lastFpsTime >= 1000) {
    currentFps = Math.round(frameCount * 1000 / (t - lastFpsTime));
    frameCount = 0;
    lastFpsTime = t;
  }
  rafId = requestAnimationFrame(trackFps);
}

// Try to get memory info from performance API (available on Hermes)
function getMemoryMb(): { used: number; total?: number } {
  try {
    // Hermes provides performance.measureMemory() or global.__MEMORY_PROFILE__
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const perf = (global as any).performance;
    if (perf?.memory) {
      return {
        used: Math.round(perf.memory.usedJSHeapSize / (1024 * 1024)),
        total: Math.round(perf.memory.totalJSHeapSize / (1024 * 1024)),
      };
    }
    // Hermes-specific: global.HermesInternal
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hermes = (global as any).HermesInternal;
    if (hermes?.getRuntimeProperties) {
      const props = hermes.getRuntimeProperties();
      const heapSize = props['Heap Size'] || props['Used Heap Size'];
      if (heapSize) {
        return { used: Math.round(Number(heapSize) / (1024 * 1024)) };
      }
    }
  } catch { /* ignore */ }
  return { used: 0 };
}

// Try to get battery info
async function getBatteryInfo(): Promise<{ level?: number; charging?: boolean }> {
  try {
    // Try expo-battery if available
    const battery = require('expo-battery');
    if (battery) {
      const level = await battery.getBatteryLevelAsync();
      const state = await battery.getBatteryStateAsync();
      return {
        level: level >= 0 ? level : undefined,
        charging: state === battery.BatteryState.CHARGING || state === battery.BatteryState.FULL,
      };
    }
  } catch { /* not installed */ }
  return {};
}

// Try to get network type
async function getNetworkType(): Promise<{ type?: string; effectiveType?: string }> {
  try {
    const network = require('expo-network');
    if (network) {
      const state = await network.getNetworkStateAsync();
      return {
        type: state.type, // wifi, cellular, none
        effectiveType: state.isInternetReachable ? (state.type === 'WIFI' ? 'wifi' : '4g') : 'none',
      };
    }
  } catch { /* not installed */ }
  return {};
}

export function startMetricsRecorder(buffer: EventBuffer): TeardownFn {
  // Start FPS tracking
  lastFpsTime = performance.now();
  frameCount = 0;
  rafId = requestAnimationFrame(trackFps);

  const interval = setInterval(async () => {
    try {
      const memory = getMemoryMb();
      const battery = await getBatteryInfo();
      const network = await getNetworkType();

      const event: DeviceMetricsEvent = {
        type: MobileEventType.DeviceMetrics,
        timestamp: now(),
        memoryUsedMb: memory.used,
        memoryTotalMb: memory.total,
        batteryLevel: battery.level,
        batteryCharging: battery.charging,
        networkType: network.type,
        networkEffectiveType: network.effectiveType,
        fps: currentFps,
      };

      buffer.push(event);
      debugLog(`Metrics: mem=${memory.used}MB fps=${currentFps} battery=${battery.level ? Math.round(battery.level * 100) + '%' : 'N/A'}`);
    } catch (err) {
      debugLog('Metrics collection error:', err);
    }
  }, METRICS_INTERVAL_MS);

  debugLog('Metrics recorder started');

  return () => {
    clearInterval(interval);
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    debugLog('Metrics recorder stopped');
  };
}
