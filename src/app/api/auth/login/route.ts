import { NextResponse } from 'next/server';
import { setSessionCookie, verifyCredentials } from '@/lib/auth';
import { checkRateLimit, getClientIp, resetRateLimit } from '@/lib/rateLimit';
import type { AuthRole } from '@/lib/types';

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { mode?: AuthRole; secret?: string };
    const mode: AuthRole = body.mode === 'ADMIN' ? 'ADMIN' : 'DOOR';
    const secret = String(body.secret || '');

    const ip = getClientIp(req);
    const rateKey = `login:${mode}:${ip}`;
    const precheck = checkRateLimit(rateKey, {
      max: LOGIN_MAX_ATTEMPTS,
      windowMs: LOGIN_WINDOW_MS,
      increment: false,
    });
    if (!precheck.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados intentos fallidos. Intenta de nuevo en ${Math.ceil(precheck.retryAfterSeconds / 60)} min.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(precheck.retryAfterSeconds) },
        }
      );
    }

    if (!verifyCredentials(mode, secret)) {
      const failed = checkRateLimit(rateKey, {
        max: LOGIN_MAX_ATTEMPTS,
        windowMs: LOGIN_WINDOW_MS,
        increment: true,
      });
      if (!failed.allowed) {
        return NextResponse.json(
          {
            error: `Demasiados intentos fallidos. Intenta de nuevo en ${Math.ceil(failed.retryAfterSeconds / 60)} min.`,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(failed.retryAfterSeconds) },
          }
        );
      }
      return NextResponse.json(
        { error: mode === 'ADMIN' ? 'Clave de administrador incorrecta.' : 'PIN de puerta incorrecto.' },
        { status: 401 }
      );
    }

    resetRateLimit(rateKey);
    await setSessionCookie(mode);
    return NextResponse.json({ ok: true, role: mode });
  } catch (err) {
    const msg = err instanceof Error && err.message.includes('must be configured')
      ? 'Configuración de seguridad incompleta en el servidor.'
      : 'Solicitud inválida.';
    const status = err instanceof Error && err.message.includes('must be configured') ? 500 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
