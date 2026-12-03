import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { AuthRole } from './types';

const COOKIE_NAME = 'pr_boleteria_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const DEV_SESSION_SECRET = 'poetas-renacidxs-dev-secret-change-me';
const DEV_ADMIN_PASSWORD = 'poetas-admin-2026';
const DEV_DOOR_PIN = '2026';

function isProdRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

function getSessionSecret(): string {
  const val = process.env.SESSION_SECRET?.trim();
  if (isProdRuntime()) {
    if (!val || val === DEV_SESSION_SECRET || val === 'poetas-renacidxs-cambia-este-secreto-en-produccion') {
      throw new Error('SESSION_SECRET must be configured with a strong secret in production.');
    }
    return val;
  }
  return val || DEV_SESSION_SECRET;
}

export function getAdminPassword(): string {
  const val = process.env.ADMIN_PASSWORD?.trim();
  if (isProdRuntime()) {
    if (!val || val === DEV_ADMIN_PASSWORD) {
      throw new Error('ADMIN_PASSWORD must be configured with a non-default password in production.');
    }
    return val;
  }
  return val || DEV_ADMIN_PASSWORD;
}

export function getDoorPin(): string {
  const val = process.env.DOOR_PIN?.trim();
  if (isProdRuntime()) {
    if (!val || val === DEV_DOOR_PIN) {
      throw new Error('DOOR_PIN must be configured with a non-default PIN in production.');
    }
    return val;
  }
  return val || DEV_DOOR_PIN;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCredentials(mode: AuthRole, secret: string): boolean {
  if (!secret) return false;
  if (mode === 'ADMIN') {
    return timingSafeEqualStr(secret.trim(), getAdminPassword().trim());
  }
  return (
    timingSafeEqualStr(secret.trim(), getDoorPin().trim()) ||
    timingSafeEqualStr(secret.trim(), getAdminPassword().trim())
  );
}

export function signSessionToken(role: AuthRole): string {
  const payload = JSON.stringify({
    role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): AuthRole | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      role?: AuthRole;
      exp?: number;
    };
    if (!parsed.role || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (parsed.role !== 'ADMIN' && parsed.role !== 'DOOR') return null;
    return parsed.role;
  } catch {
    return null;
  }
}

export async function getCurrentRole(): Promise<AuthRole | null> {
  const store = await cookies();
  return verifySessionToken(store.get(COOKIE_NAME)?.value);
}

export async function setSessionCookie(role: AuthRole): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, signSessionToken(role), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function requireAdmin(): Promise<boolean> {
  const role = await getCurrentRole();
  return role === 'ADMIN';
}

export async function requireDoorOrAdmin(): Promise<boolean> {
  const role = await getCurrentRole();
  return role === 'ADMIN' || role === 'DOOR';
}
