import { NextResponse } from 'next/server';
import { DomainError, recordClientOrderActivityByToken } from '@/lib/db';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import type { OrderActivityType } from '@/lib/types';

const ALLOWED_CLIENT_EVENTS = new Set<OrderActivityType>([
  'COPIED_AMOUNT',
  'COPIED_ACCOUNT',
  'OPENED_WHATSAPP',
  'VIEWED_TICKET',
]);

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const ip = getClientIp(req);
    const limit = checkRateLimit(`ticket-act:${ip}:${token}`, {
      max: 25,
      windowMs: 5 * 60 * 1000,
    });
    if (!limit.allowed) {
      return NextResponse.json({ ok: true });
    }

    const body = (await req.json()) as { eventType?: OrderActivityType; detail?: string };
    if (!body.eventType || !ALLOWED_CLIENT_EVENTS.has(body.eventType)) {
      return NextResponse.json({ error: 'Evento de actividad inválido.' }, { status: 400 });
    }

    const found = await recordClientOrderActivityByToken(
      token,
      body.eventType,
      typeof body.detail === 'string' ? body.detail : ''
    );
    if (!found) {
      return NextResponse.json({ error: 'Boleta no encontrada.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'No se pudo registrar la actividad.' }, { status: 500 });
  }
}
