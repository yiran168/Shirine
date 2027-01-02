export interface Env {
  DB: D1Database;
  ANALYTICS_TOKEN?:string;
  ANALYTICS_ACCOUNT?:string;
  ANALYTICS_SCRIPT?:string;
  ANALYTICS_DATABASE?:string;
  ANALYTICS_BUCKET?:string;
  STORAGE?: R2Bucket;
  JWT_SECRET: string;
  SHIRINE_RELEASE?: string;
  PUBLIC_R2_URL?: string;
  MANAGED_R2_ORIGIN?: string;
  SETUP_TOKEN?: string;
  CF_TURNSTILE_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  ENVIRONMENT?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
}

export interface UserPayload {
  id: number;
  username: string;
  role: 'superadmin' | 'admin' | 'user';
  workspaceAccess?: import("../../shared/workspace-access").WorkspaceAccess;
  sessionVersion?: number;
  jti?: string;
}

export type Variables = {
  user?: UserPayload;
  authBackendError?: boolean;
  publicMediaOrigins?: string[];
};
