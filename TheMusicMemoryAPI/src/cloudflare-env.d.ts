/// <reference types="@cloudflare/workers-types" />

declare namespace Cloudflare {
  interface Env {
    APP_API_KEY: string;
    DB: D1Database;
    CORS_ORIGIN: string;
    ENCRYPTION_KEY?: string;
    JWT_SECRET: string;
  }
}
