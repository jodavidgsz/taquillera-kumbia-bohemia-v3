import { NextResponse } from 'next/server';
import { setSessionCookie, verifyCredentials } from '@/lib/auth';
import type { AuthRole } from '@/lib/types';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { mode?: AuthRole; secret?: string };
    const mode: AuthRole = body.mode === 'ADMIN' ? 'ADMIN' : 'DOOR';
    const secret = String(body.secret || '');

    if (!verifyCredentials(mode, secret)) {
      return NextResponse.json(
        { error: mode === 'ADMIN' ? 'Clave de administrador incorrecta.' : 'PIN de puerta incorrecto.' },
        { status: 401 }
      );
    }

    await setSessionCookie(mode);
    return NextResponse.json({ ok: true, role: mode });
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }
}
