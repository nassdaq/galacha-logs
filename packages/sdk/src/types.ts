import type { eventWithTime } from 'rrweb';

// ── Public API types ──

export interface GalachaConfig {
  /** Project API key from the Galacha dashboard */
  projectKey: string;
  /** Base URL for the ingest API (default: "https://api.galacha.me") */
  apiUrl?: string;
  /** Mask all text input values in recordings (default: true) */
  maskInputs?: boolean;
  /** Flush buffer interval in ms (default: 5000) */
  flushIntervalMs?: number;
  /** Max events before forced flush (default: 50) */
  flushMaxEvents?: number;
  /** Session inactivity timeout in ms (default: 1800000 = 30min) */
  sessionTimeoutMs?: number;
  /** Enable network request capture (default: true) */
  captureNetwork?: boolean;
  /** Enable JS error capture (default: true) */
  captureErrors?: boolean;
  /** Enable console log capture (default: true) */
  captureConsole?: boolean;
  /** Sampling config */
  sampling?: {
    mousemove?: number | false;
    scroll?: number;
    input?: 'last' | 'all';
  };
  /** Optional user identifier (email, userId, etc.) — shorthand for calling identify() */
  identifier?: string;
  /** Optional user traits to attach (e.g. { plan: 'pro', name: 'John' }) */
  traits?: Record<string, string | number | boolean>;
}

export interface ResolvedConfig {
  projectKey: string;
  apiUrl: string;
  maskInputs: boolean;
  flushIntervalMs: number;
  flushMaxEvents: number;
  sessionTimeoutMs: number;
  captureNetwork: boolean;
  captureErrors: boolean;
  captureConsole: boolean;
  sampling?: GalachaConfig['sampling'];
}

export interface UserIdentity {
  userId: string;
  traits?: Record<string, string | number | boolean>;
}

// ── Event types ──

export enum CustomEventType {
  JsError = 'js_error',
  NetworkRequest = 'network_request',
  ViewportResize = 'viewport_resize',
  VisibilityChange = 'visibility_change',
  MouseClick = 'mouse_click_detail',
  Identify = 'identify',
  ConsoleLog = 'console_log',
  SessionMeta = 'session_meta',
}

export interface BaseCustomEvent {
  type: CustomEventType;
  timestamp: number;
}

export interface JsErrorEvent extends BaseCustomEvent {
  type: CustomEventType.JsError;
  message: string;
  source?: string;
  lineno?: number;
  colno?: number;
  stack?: string;
}

export interface NetworkRequestEvent extends BaseCustomEvent {
  type: CustomEventType.NetworkRequest;
  method: string;
  url: string;
  status: number;
  duration: number;
  requestSize?: number;
  responseSize?: number;
  initiator: 'fetch' | 'xhr';
}

export interface ViewportResizeEvent extends BaseCustomEvent {
  type: CustomEventType.ViewportResize;
  width: number;
  height: number;
}

export interface VisibilityChangeEvent extends BaseCustomEvent {
  type: CustomEventType.VisibilityChange;
  state: DocumentVisibilityState;
}

export interface MouseClickDetailEvent extends BaseCustomEvent {
  type: CustomEventType.MouseClick;
  x: number;
  y: number;
  target: string;
}

export interface IdentifyEvent extends BaseCustomEvent {
  type: CustomEventType.Identify;
  userId: string;
  traits?: Record<string, string | number | boolean>;
}

export interface ConsoleLogEvent extends BaseCustomEvent {
  type: CustomEventType.ConsoleLog;
  level: 'log' | 'warn' | 'error' | 'info' | 'debug';
  message: string;
}

export interface SessionMetaEvent extends BaseCustomEvent {
  type: CustomEventType.SessionMeta;
  userAgent: string;
  language: string;
  screenWidth: number;
  screenHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  url: string;
  referrer: string;
  timezone: string;
  colorScheme: 'dark' | 'light' | 'unknown';
  devicePixelRatio: number;
  touchSupport: boolean;
  connectionType: string;
}

export type GalachaCustomEvent =
  | JsErrorEvent
  | NetworkRequestEvent
  | ViewportResizeEvent
  | VisibilityChangeEvent
  | MouseClickDetailEvent
  | IdentifyEvent
  | ConsoleLogEvent
  | SessionMetaEvent;

/** Anything that can go into the event buffer — rrweb DOM events + our custom events */
export type GalachaEvent = eventWithTime | GalachaCustomEvent;

// ── Transport types ──

export interface EventBatch {
  visitor_id: string;
  session_id: string;
  events: GalachaEvent[];
  user_identifier?: string;
  user_traits?: Record<string, string | number | boolean>;
}

// ── Session types ──

export interface SessionData {
  sessionId: string;
  lastActivity: number;
}

export interface VisitorData {
  visitorId: string;
}

// ── Teardown helper ──

export type TeardownFn = () => void;
