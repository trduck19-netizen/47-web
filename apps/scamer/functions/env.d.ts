declare global {
  interface D1Result<T = Record<string, unknown>> {
    results: T[];
    success: boolean;
    meta?: { changes?: number; last_row_id?: number; duration?: number };
  }

  interface D1PreparedStatement {
    bind(...values: unknown[]): D1PreparedStatement;
    first<T = unknown>(colName?: string): Promise<T | null>;
    all<T = unknown>(): Promise<D1Result<T>>;
    run(): Promise<D1Result<never>>;
  }

  interface D1Database {
    prepare(query: string): D1PreparedStatement;
    batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
    exec(query: string): Promise<{ count: number; duration: number }>;
  }

  interface Fetcher {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  }

  interface ScheduledEvent {
    cron: string;
    scheduledTime: number;
    noRetry(): void;
  }

  interface ExecutionContext {
    waitUntil(promise: Promise<unknown>): void;
    passThroughOnException(): void;
  }

  const __BUILD_ID__: string | undefined;
  const __BUILD_TIME__: string | undefined;
}

export interface ScamerEnv {
  DB: D1Database;
  ENVIRONMENT?: string;
  PEPPER_SALT?: string;
  PASSWORD_PEPPER?: string;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  CRON_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  ADMIN_TURNSTILE_ENABLED?: string;
  PUBLIC_REPORT_TURNSTILE_ENABLED?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_BOT_USERNAME?: string;
  WORKER_SERVICE?: string;
}

export interface CloudflareEventContext {
  request: Request;
  env: ScamerEnv;
  waitUntil(promise: Promise<unknown>): void;
  next(): Promise<Response>;
}
