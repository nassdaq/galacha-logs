/**
 * Galacha React Native SDK - Session Management
 * Uses AsyncStorage for persistent storage (async unlike web's sync localStorage)
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { generateId, now, debugLog } from './utils';

const VISITOR_KEY = '@galacha/visitor';
const SESSION_KEY = '@galacha/session';

interface StoredVisitor {
  visitorId: string;
}

interface StoredSession {
  sessionId: string;
  lastActivity: number;
}

export class SessionManager {
  private sessionTimeoutMs: number;
  private _visitorId: string;
  private _sessionId: string;
  private _lastActivity: number = now();
  private _userId?: string;
  private _userTraits?: Record<string, string | number | boolean>;
  private _initialized: boolean = false;
  private _initPromise: Promise<void> | null = null;

  constructor(sessionTimeoutMs: number) {
    this.sessionTimeoutMs = sessionTimeoutMs;
    // Generate temporary IDs immediately so the SDK is usable before async init completes
    this._visitorId = generateId();
    this._sessionId = generateId();
  }

  /**
   * Initialize session manager by loading from storage
   * Must be called before accessing session data for persistence
   */
  async initialize(): Promise<void> {
    if (this._initialized) return;
    if (this._initPromise) return this._initPromise;

    this._initPromise = this._loadFromStorage();
    await this._initPromise;
    this._initialized = true;
  }

  private async _loadFromStorage(): Promise<void> {
    // Load or create visitor ID
    try {
      const visitorData = await AsyncStorage.getItem(VISITOR_KEY);
      if (visitorData) {
        const parsed: StoredVisitor = JSON.parse(visitorData);
        if (parsed.visitorId) {
          this._visitorId = parsed.visitorId;
          debugLog('Loaded visitor ID:', this._visitorId);
        }
      } else {
        // Save the temporary ID we generated in constructor
        debugLog('Created new visitor ID:', this._visitorId);
        await this._saveVisitor();
      }
    } catch {
      debugLog('Failed to load visitor ID from storage, using generated ID');
      await this._saveVisitor();
    }

    // Try to resume the previous session if it's still within the timeout window.
    // This prevents charging a new credit every time the user reopens the app.
    try {
      const sessionData = await AsyncStorage.getItem(SESSION_KEY);
      if (sessionData) {
        const parsed: StoredSession = JSON.parse(sessionData);
        if (parsed.sessionId && typeof parsed.lastActivity === 'number') {
          const elapsed = now() - parsed.lastActivity;
          if (elapsed < this.sessionTimeoutMs) {
            this._sessionId = parsed.sessionId;
            this._lastActivity = now();
            debugLog('Resumed session:', this._sessionId, `(${Math.round(elapsed / 1000)}s since last activity)`);
            await this._saveSession();
            return;
          }
          debugLog('Previous session expired, starting new one');
        }
      }
    } catch {
      debugLog('Failed to load previous session');
    }

    // No valid previous session — start fresh
    debugLog('New session for app launch:', this._sessionId);
    await this._saveSession();
  }

  private async _saveVisitor(): Promise<void> {
    try {
      await AsyncStorage.setItem(
        VISITOR_KEY,
        JSON.stringify({ visitorId: this._visitorId })
      );
    } catch {
      debugLog('Failed to save visitor ID');
    }
  }

  private async _saveSession(): Promise<void> {
    try {
      await AsyncStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          sessionId: this._sessionId,
          lastActivity: this._lastActivity,
        })
      );
    } catch {
      debugLog('Failed to save session');
    }
  }

  /**
   * Get visitor ID (long-lived, persists across sessions)
   * Always returns a valid ID (either from storage or generated)
   */
  get visitorId(): string {
    return this._visitorId;
  }

  /**
   * Get session ID (rotates on inactivity)
   * Always returns a valid ID
   */
  get sessionId(): string {
    this._touchSession();
    return this._sessionId;
  }

  /**
   * Get user ID if identified
   */
  get userId(): string | undefined {
    return this._userId;
  }

  /**
   * Get user traits if identified
   */
  get userTraits(): Record<string, string | number | boolean> | undefined {
    return this._userTraits;
  }

  /**
   * Check if user is identified
   */
  get isIdentified(): boolean {
    return this._userId !== undefined;
  }

  /**
   * Check if session manager is fully initialized
   */
  get isInitialized(): boolean {
    return this._initialized;
  }

  /**
   * Identify the user
   */
  identify(
    userId: string,
    traits?: Record<string, string | number | boolean>
  ): void {
    this._userId = userId;
    if (traits) {
      this._userTraits = { ...this._userTraits, ...traits };
    }
    debugLog('User identified:', userId, traits);
  }

  /**
   * Touch session to update last activity and potentially rotate
   */
  private _touchSession(): void {
    const elapsed = now() - this._lastActivity;

    if (elapsed >= this.sessionTimeoutMs) {
      // Session expired, rotate
      this._sessionId = generateId();
      debugLog('Session rotated:', this._sessionId);
    }

    this._lastActivity = now();
    // Save asynchronously, don't block
    this._saveSession().catch(() => {});
  }

  /**
   * Force session rotation (useful for testing)
   */
  async rotateSession(): Promise<void> {
    this._sessionId = generateId();
    this._lastActivity = now();
    await this._saveSession();
    debugLog('Session force rotated:', this._sessionId);
  }

  /**
   * Clear all stored data
   */
  async clear(): Promise<void> {
    this._visitorId = generateId();
    this._sessionId = generateId();
    this._userId = undefined;
    this._userTraits = undefined;
    this._initialized = false;
    this._initPromise = null;

    try {
      await AsyncStorage.removeItem(VISITOR_KEY);
      await AsyncStorage.removeItem(SESSION_KEY);
      debugLog('Session data cleared');
    } catch {
      debugLog('Failed to clear session data');
    }
  }
}
