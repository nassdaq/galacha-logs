/**
 * Galacha React Native SDK
 * Session recording and analytics for React Native apps
 */

import { Platform, Dimensions, NativeModules } from 'react-native';
import {
  GalachaConfig,
  ResolvedConfig,
  MobileEventType,
  DeviceInfoEvent,
  SessionMetaEvent,
  IdentifyEvent,
  CustomEventPayload,
  TeardownFn,
  AppLaunchEvent,
} from './types';
import { SessionManager } from './session';
import { Transport } from './transport';
import { EventBuffer } from './buffer';
import { startLifecycleRecorder } from './recorder/lifecycle';
import { startErrorRecorder } from './recorder/errors';
import { startNetworkRecorder } from './recorder/network';
import { startTouchRecorder } from './recorder/touch';
import { startScreenRecorder, setPrivacyMode } from './recorder/screen';
import { startMetricsRecorder } from './recorder/metrics';
import { startViewTreeRecorder } from './recorder/viewtree';
import { setGlobalBuffer } from './components/TouchCapture';
import { createNavigationRecorder, trackScreen } from './recorder/navigation';
import {
  now,
  debugLog,
  warnLog,
  generateId,
  validateEventName,
  sanitizeProperties,
} from './utils';

// Re-export types
export * from './types';
export { createTouchHandlers } from './recorder/touch';
// Re-export TouchCaptureView with auto-connected buffer
export { GalachaTouchCaptureView as TouchCaptureView } from './components/TouchCapture';
export { createNavigationRecorder, trackScreen } from './recorder/navigation';
export { GalachaPrivate } from './components/GalachaPrivate';

// Constants
const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const MAX_EVENT_NAME_LENGTH = 200;
const MAX_USER_ID_LENGTH = 256;

// Default configuration
const DEFAULT_CONFIG: Omit<ResolvedConfig, 'projectKey'> = {
  apiUrl: 'https://api.galacha.me',
  captureTouches: true,
  captureNetwork: true,
  captureErrors: true,
  maskTextInputs: true,
  captureScreen: true,
  captureMode: 'pixel',
  screenCaptureFps: 1,
  screenCaptureQuality: 0.4,
  screenCaptureScale: 0.35,
  flushIntervalMs: 5000,
  flushMaxEvents: 50,
  sessionTimeoutMs: THIRTY_MINUTES_MS,
};

// SDK state
let isInitialized = false;
let sessionManager: SessionManager | null = null;
let transport: Transport | null = null;
let buffer: EventBuffer | null = null;
let config: ResolvedConfig | null = null;
let teardownFns: TeardownFn[] = [];

/**
 * Get device information
 */
function getDeviceInfo(): DeviceInfoEvent {
  const { width, height, scale } = Dimensions.get('window');

  // Get locale and timezone
  let locale = 'en-US';
  let timezone = 'UTC';

  try {
    // Try to get locale from native modules
    if (Platform.OS === 'ios') {
      const settings = NativeModules.SettingsManager?.settings;
      locale = settings?.AppleLocale || settings?.AppleLanguages?.[0] || locale;
    } else if (Platform.OS === 'android') {
      locale = NativeModules.I18nManager?.localeIdentifier || locale;
    }
  } catch {
    // Use defaults
  }

  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // Use default
  }

  // Get OS version
  const osVersion = Platform.Version?.toString() || 'unknown';

  // Get device model (best effort)
  let deviceModel = 'unknown';
  try {
    if (Platform.OS === 'ios') {
      // iOS doesn't expose model directly, but we can get constants
      deviceModel = Platform.constants?.systemName || 'iOS';
    } else if (Platform.OS === 'android') {
      deviceModel = Platform.constants?.Model || 'Android';
    }
  } catch {
    // Use default
  }

  return {
    type: MobileEventType.DeviceInfo,
    timestamp: now(),
    platform: Platform.OS as 'ios' | 'android',
    osVersion,
    deviceModel,
    screenWidth: Math.round(width),
    screenHeight: Math.round(height),
    screenScale: scale,
    locale,
    timezone,
  };
}

/**
 * Initialize the Galacha SDK
 * @param userConfig - Configuration options including projectKey
 */
async function init(userConfig: GalachaConfig): Promise<void> {
  if (!userConfig.projectKey) {
    warnLog('projectKey is required');
    return;
  }

  // If already initialized, just update identifier/traits
  if (isInitialized && sessionManager) {
    if (userConfig.identifier) {
      sessionManager.identify(userConfig.identifier, userConfig.traits);
      emitIdentifyEvent(userConfig.identifier, userConfig.traits);
    }
    return;
  }

  // Resolve config with defaults
  config = {
    ...DEFAULT_CONFIG,
    ...userConfig,
  } as ResolvedConfig;

  debugLog('Initializing with config:', config);

  // Initialize session manager
  sessionManager = new SessionManager(config.sessionTimeoutMs);
  await sessionManager.initialize();

  // Initialize transport
  transport = new Transport(config.apiUrl, config.projectKey);

  // Initialize buffer
  buffer = new EventBuffer(config, sessionManager, transport);
  setGlobalBuffer(buffer as unknown as { push: (event: unknown) => void });

  // Emit session meta event with device info
  const deviceInfo = getDeviceInfo();
  const metaEvent: SessionMetaEvent = {
    type: MobileEventType.SessionMeta,
    timestamp: now(),
    device: deviceInfo,
  };
  buffer.push(metaEvent);

  // Emit app launch event
  const launchEvent: AppLaunchEvent = {
    type: MobileEventType.AppLaunch,
    timestamp: now(),
    coldStart: true, // Assuming cold start on init
  };
  buffer.push(launchEvent);

  // Handle initial identification
  if (userConfig.identifier) {
    sessionManager.identify(userConfig.identifier, userConfig.traits);
    emitIdentifyEvent(userConfig.identifier, userConfig.traits);
  }

  // Start recorders based on config
  const recorderTeardowns: TeardownFn[] = [];

  // Always start lifecycle recorder
  recorderTeardowns.push(startLifecycleRecorder(buffer));

  // Start error recorder if enabled
  if (config.captureErrors) {
    recorderTeardowns.push(startErrorRecorder(buffer));
  }

  // Start network recorder if enabled
  if (config.captureNetwork) {
    recorderTeardowns.push(startNetworkRecorder(buffer, config.apiUrl));
  }

  // Start touch recorder if enabled
  if (config.captureTouches) {
    recorderTeardowns.push(startTouchRecorder(buffer));
  }

  // Start screen capture if enabled
  if (config.captureScreen) {
    const captureMode = config.captureMode || 'semantic';

    // Both pixel and semantic modes go through native module
    recorderTeardowns.push(startScreenRecorder(buffer, {
      fps: config.screenCaptureFps ?? 1,
      quality: config.screenCaptureQuality ?? 0.4,
      scale: config.screenCaptureScale ?? 0.35,
      maskTextInputs: config.maskTextInputs ?? true,
      mode: captureMode,
    }));
  }

  // Always capture device metrics (CPU, memory, battery, network, FPS)
  recorderTeardowns.push(startMetricsRecorder(buffer));

  teardownFns = recorderTeardowns;

  // Start buffer flush timer
  buffer.start();

  isInitialized = true;
  debugLog('SDK initialized successfully');
}

/**
 * Emit identify event
 */
function emitIdentifyEvent(
  userId: string,
  traits?: Record<string, string | number | boolean>
): void {
  if (!buffer) return;

  const event: IdentifyEvent = {
    type: MobileEventType.Identify,
    timestamp: now(),
    userId,
    traits,
  };

  buffer.push(event);
  debugLog('Identify event emitted:', userId);
}

/**
 * Identify the current user
 * @param userId - Unique user identifier (max 256 characters)
 * @param traits - Optional user properties
 */
function identify(
  userId: string,
  traits?: Record<string, string | number | boolean>
): void {
  if (!isInitialized || !sessionManager) {
    warnLog('SDK not initialized. Call init() first.');
    return;
  }

  // Validate userId
  if (!userId || typeof userId !== 'string') {
    warnLog('identify() requires a string userId');
    return;
  }

  const validUserId =
    userId.length > MAX_USER_ID_LENGTH
      ? userId.slice(0, MAX_USER_ID_LENGTH)
      : userId;

  sessionManager.identify(validUserId, traits);
  emitIdentifyEvent(validUserId, traits);
}

/**
 * Track a custom event
 * @param name - Event name (max 200 characters)
 * @param properties - Optional event properties (JSON-serializable)
 * @example
 * track('purchase', { productId: 'abc', amount: 99.99 });
 */
function track(name: string, properties?: Record<string, unknown>): void {
  if (!isInitialized || !buffer) {
    warnLog('SDK not initialized. Call init() first.');
    return;
  }

  // Validate and sanitize event name
  const validName = validateEventName(name, MAX_EVENT_NAME_LENGTH);
  if (!validName) {
    warnLog('track() requires a string name');
    return;
  }

  // Sanitize properties
  const sanitized = sanitizeProperties(properties);

  const event: CustomEventPayload = {
    type: MobileEventType.CustomEvent,
    timestamp: now(),
    name: validName,
    properties: sanitized,
  };

  buffer.push(event);
  debugLog('Custom event tracked:', validName);
}

/**
 * Manually track a screen view (for non-React Navigation apps)
 * @param screenName - Name of the screen
 * @param params - Optional screen parameters
 */
function screen(screenName: string, params?: Record<string, unknown>): void {
  if (!isInitialized || !buffer) {
    warnLog('SDK not initialized. Call init() first.');
    return;
  }

  // Validate screen name
  if (!screenName || typeof screenName !== 'string') {
    warnLog('screen() requires a string screenName');
    return;
  }

  trackScreen(buffer, screenName, params);
}

/**
 * Flush events immediately
 */
async function flush(): Promise<void> {
  if (!buffer) {
    warnLog('SDK not initialized. Call init() first.');
    return;
  }

  await buffer.flushImmediate();
  debugLog('Manual flush completed');
}

/**
 * Stop the SDK and cleanup
 */
async function stop(): Promise<void> {
  if (!isInitialized) {
    return;
  }

  debugLog('Stopping SDK...');

  // Flush remaining events
  if (buffer) {
    await buffer.flushImmediate();
    buffer.stop();
  }

  // Run all teardown functions
  for (const teardown of teardownFns) {
    teardown();
  }

  // Reset state
  teardownFns = [];
  sessionManager = null;
  transport = null;
  buffer = null;
  setGlobalBuffer(null);
  config = null;
  isInitialized = false;

  debugLog('SDK stopped');
}

/**
 * Get current session ID (for debugging)
 */
function getSessionId(): string | null {
  return sessionManager?.sessionId ?? null;
}

/**
 * Get current visitor ID (for debugging)
 */
function getVisitorId(): string | null {
  return sessionManager?.visitorId ?? null;
}

/**
 * Check if SDK is initialized
 */
function isReady(): boolean {
  return isInitialized;
}

/**
 * Get the event buffer (for advanced usage like navigation recorder)
 */
function getBuffer(): EventBuffer | null {
  return buffer;
}

// Create the Galacha object
const Galacha = {
  init,
  identify,
  track,
  screen,
  flush,
  stop,
  setPrivacyMode,
  getSessionId,
  getVisitorId,
  isReady,
  getBuffer,
  generateId,
};

export default Galacha;

// Named exports for tree-shaking
export {
  init,
  identify,
  track,
  screen,
  flush,
  stop,
  setPrivacyMode,
  getSessionId,
  getVisitorId,
  isReady,
  getBuffer,
  generateId,
};
