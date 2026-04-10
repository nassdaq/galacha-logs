/**
 * Galacha React Native SDK - Type Definitions
 */

// Configuration types
export interface GalachaConfig {
  /** Required API key for authentication */
  projectKey: string;
  /** API endpoint URL (default: https://api.galacha.me) */
  apiUrl?: string;
  /** Optional user identifier */
  identifier?: string;
  /** Optional user traits/properties */
  traits?: Record<string, string | number | boolean>;
  /** Capture touch events (default: true) */
  captureTouches?: boolean;
  /** Capture network requests (default: true) */
  captureNetwork?: boolean;
  /** Capture JS errors (default: true) */
  captureErrors?: boolean;
  /** Mask text input values for privacy (default: true) */
  maskTextInputs?: boolean;
  /** Enable screen capture (default: true) */
  captureScreen?: boolean;
  /** Capture mode: 'pixel' for screenshots, 'semantic' for view tree serialization (default: 'semantic') */
  captureMode?: string;
  /** Screen capture FPS 1-4 (default: 1) */
  screenCaptureFps?: number;
  /** JPEG quality 0.1-1.0 (default: 0.4) */
  screenCaptureQuality?: number;
  /** Capture scale 0.25-1.0, lower = smaller frames (default: 0.35) */
  screenCaptureScale?: number;
  /** Event flush interval in ms (default: 5000) */
  flushIntervalMs?: number;
  /** Max events before flush (default: 50) */
  flushMaxEvents?: number;
  /** Session timeout in ms (default: 1800000 / 30 minutes) */
  sessionTimeoutMs?: number;
}

export interface ResolvedConfig extends Required<Omit<GalachaConfig, 'identifier' | 'traits'>> {
  identifier?: string;
  traits?: Record<string, string | number | boolean>;
}

// Mobile-specific event types
export enum MobileEventType {
  // App lifecycle
  AppStateChange = 'app_state_change',
  AppLaunch = 'app_launch',
  AppCrash = 'app_crash',

  // Navigation
  ScreenView = 'screen_view',
  NavigationStateChange = 'navigation_state',

  // Interactions
  Touch = 'touch',
  Gesture = 'gesture',

  // Device
  DeviceInfo = 'device_info',
  DeviceMetrics = 'device_metrics',
  MemoryWarning = 'memory_warning',

  // Screen capture
  ScreenSnapshot = 'screen_snapshot',
  ScreenDiff = 'screen_diff',

  // Shared with web
  Identify = 'identify',
  NetworkRequest = 'network_request',
  JsError = 'js_error',
  CustomEvent = 'custom',
  SessionMeta = 'session_meta',
}

// Base event interface
export interface BaseEvent {
  type: MobileEventType;
  timestamp: number;
}

// App lifecycle events
export interface AppStateChangeEvent extends BaseEvent {
  type: MobileEventType.AppStateChange;
  state: 'active' | 'background' | 'inactive' | 'unknown' | 'extension';
  previousState?: string;
}

export interface AppLaunchEvent extends BaseEvent {
  type: MobileEventType.AppLaunch;
  coldStart: boolean;
}

export interface AppCrashEvent extends BaseEvent {
  type: MobileEventType.AppCrash;
  message: string;
  stack?: string;
  fatal: boolean;
}

// Navigation events
export interface ScreenViewEvent extends BaseEvent {
  type: MobileEventType.ScreenView;
  screenName: string;
  params?: Record<string, unknown>;
}

export interface NavigationStateChangeEvent extends BaseEvent {
  type: MobileEventType.NavigationStateChange;
  state: unknown;
  routeName: string;
}

// Interaction events
export interface TouchEvent extends BaseEvent {
  type: MobileEventType.Touch;
  action: 'press' | 'release' | 'move' | 'long_press';
  /** Normalized [0-1] coordinate if `normalized: true`, otherwise raw pixels (legacy) */
  x: number;
  y: number;
  /** True if x/y are normalized [0-1] relative to screen dimensions */
  normalized?: boolean;
  target?: string;
}

export interface GestureEvent extends BaseEvent {
  type: MobileEventType.Gesture;
  gesture: 'swipe' | 'pinch' | 'rotate' | 'pan';
  direction?: 'up' | 'down' | 'left' | 'right';
  velocity?: number;
  scale?: number;
}

// Device events
export interface DeviceInfoEvent extends BaseEvent {
  type: MobileEventType.DeviceInfo;
  platform: 'ios' | 'android';
  osVersion: string;
  deviceModel: string;
  appVersion?: string;
  appBuild?: string;
  screenWidth: number;
  screenHeight: number;
  screenScale: number;
  locale: string;
  timezone: string;
}

export interface DeviceMetricsEvent extends BaseEvent {
  type: MobileEventType.DeviceMetrics;
  memoryUsedMb: number;
  memoryTotalMb?: number;
  cpuUsage?: number; // 0-100
  batteryLevel?: number; // 0-1
  batteryCharging?: boolean;
  networkType?: string; // wifi, cellular, none
  networkEffectiveType?: string; // 4g, 3g, 2g
  fps?: number;
  thermalState?: string; // nominal, fair, serious, critical (iOS)
}

export interface MemoryWarningEvent extends BaseEvent {
  type: MobileEventType.MemoryWarning;
}

// Network event
export interface NetworkRequestEvent extends BaseEvent {
  type: MobileEventType.NetworkRequest;
  method: string;
  url: string;
  status: number;
  duration: number;
  requestSize?: number;
  responseSize?: number;
}

// Error event
export interface JsErrorEvent extends BaseEvent {
  type: MobileEventType.JsError;
  message: string;
  source?: string;
  lineno?: number;
  colno?: number;
  stack?: string;
  componentStack?: string;
}

// Identify event
export interface IdentifyEvent extends BaseEvent {
  type: MobileEventType.Identify;
  userId: string;
  traits?: Record<string, string | number | boolean>;
}

// Custom event
export interface CustomEventPayload extends BaseEvent {
  type: MobileEventType.CustomEvent;
  name: string;
  properties?: Record<string, unknown>;
}

// Session meta event
export interface SessionMetaEvent extends BaseEvent {
  type: MobileEventType.SessionMeta;
  device: DeviceInfoEvent;
}

// Screen capture events
export interface ScreenSnapshotEvent extends BaseEvent {
  type: MobileEventType.ScreenSnapshot;
  width: number;
  height: number;
  scale: number;
  format: 'jpeg' | 'png';
  data: string; // base64
}

export interface ScreenDiffEvent extends BaseEvent {
  type: MobileEventType.ScreenDiff;
  x: number;
  y: number;
  width: number;
  height: number;
  format: 'jpeg' | 'png';
  data: string; // base64
}

// Union type of all events
export type GalachaEvent =
  | AppStateChangeEvent
  | AppLaunchEvent
  | AppCrashEvent
  | ScreenViewEvent
  | NavigationStateChangeEvent
  | TouchEvent
  | GestureEvent
  | DeviceInfoEvent
  | DeviceMetricsEvent
  | MemoryWarningEvent
  | NetworkRequestEvent
  | JsErrorEvent
  | IdentifyEvent
  | CustomEventPayload
  | SessionMetaEvent
  | ScreenSnapshotEvent
  | ScreenDiffEvent;

// Event batch for transport
export interface EventBatch {
  visitor_id: string;
  session_id: string;
  events: GalachaEvent[];
  user_identifier?: string;
  user_traits?: Record<string, string | number | boolean>;
  platform: 'react-native';
}

// Teardown function type
export type TeardownFn = () => void;
