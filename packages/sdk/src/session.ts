import type { SessionData, VisitorData } from './types';
import { generateId, now } from './utils';

const VISITOR_KEY = 'galacha_visitor';
const SESSION_KEY = 'galacha_session';

export class SessionManager {
  private sessionTimeoutMs: number;
  private _visitorId: string;
  private _sessionId: string;
  private _lastActivity: number;
  private _userId: string | undefined;
  private _userTraits: Record<string, string | number | boolean> | undefined;

  constructor(sessionTimeoutMs: number) {
    this.sessionTimeoutMs = sessionTimeoutMs;
    this._visitorId = this.loadOrCreateVisitor();
    const session = this.loadOrCreateSession();
    this._sessionId = session.sessionId;
    this._lastActivity = session.lastActivity;
  }

  get visitorId(): string {
    return this._visitorId;
  }

  get sessionId(): string {
    this.touchSession();
    return this._sessionId;
  }

  get userId(): string | undefined {
    return this._userId;
  }

  get userTraits(): Record<string, string | number | boolean> | undefined {
    return this._userTraits;
  }

  /** Mark user identity */
  identify(userId: string, traits?: Record<string, string | number | boolean>): void {
    this._userId = userId;
    this._userTraits = traits;
  }

  /** Update last-activity timestamp; rotate session if expired */
  touchSession(): void {
    const elapsed = now() - this._lastActivity;
    if (elapsed > this.sessionTimeoutMs) {
      this._sessionId = generateId();
    }
    this._lastActivity = now();
    this.persistSession();
  }

  // ── Persistence helpers ──

  private loadOrCreateVisitor(): string {
    try {
      const raw = localStorage.getItem(VISITOR_KEY);
      if (raw) {
        const data: VisitorData = JSON.parse(raw);
        if (data.visitorId) return data.visitorId;
      }
    } catch {
      // localStorage may be unavailable
    }
    const id = generateId();
    try {
      localStorage.setItem(VISITOR_KEY, JSON.stringify({ visitorId: id } satisfies VisitorData));
    } catch {
      // best-effort
    }
    return id;
  }

  private loadOrCreateSession(): SessionData {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw) {
        const data: SessionData = JSON.parse(raw);
        if (data.sessionId) {
          const elapsed = now() - data.lastActivity;
          if (elapsed <= this.sessionTimeoutMs) {
            return data;
          }
        }
      }
    } catch {
      // sessionStorage may be unavailable
    }
    const session: SessionData = { sessionId: generateId(), lastActivity: now() };
    this.persistSession(session);
    return session;
  }

  private persistSession(data?: SessionData): void {
    const session: SessionData = data ?? {
      sessionId: this._sessionId,
      lastActivity: this._lastActivity,
    };
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // best-effort
    }
  }
}
