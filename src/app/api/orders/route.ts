import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import {
  createOrderAtomic,
  DomainError,
  listOrders,
  type CreateOnlineOrderInput,
} from '@/lib/db';
import { normalizeColombianPhone, summarizeUserAgent } from '@/lib/format';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import type { OrderStatus } from '@/lib/types';

const ORDERS_IP_MAX = 6;
const ORDERS_IP_WINDOW_MS = 10 * 60 * 1000;
const ORDERS_PHONE_MAX = 3;
const ORDERS_PHONE_WINDOW_MS = 30 * 60 * 1000;

export async function GET(req: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const url = new URL(req.url);
  const eventId = url.searchParams.get('eventId') || undefined;
  const statusParam = url.searchParams.get('status') as OrderStatus | null;
  const orders = await listOrders(eventId, statusParam || undefined);
  return NextResponse.json(orders);
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`orders:ip:${ip}`, {
      max: ORDERS_IP_MAX,
      windowMs: ORDERS_IP_WINDOW_MS,
    });
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: 'Demasiadas reservas desde esta conexión. Intenta de nuevo en unos minutos.' },
        { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSeconds) } }
      );
    }

    const body = (await req.json()) as CreateOnlineOrderInput & { _honey?: string };
    if (body._honey && body._honey.trim() !== '') {
      return NextResponse.json({ error: 'Solicitud rechazada.' }, { status: 400 });
    }

    const phone = normalizeColombianPhone(String(body.buyerWhatsapp || ''));
    if (phone.length >= 10) {
      const phoneLimit = checkRateLimit(`orders:phone:${phone}`, {
        max: ORDERS_PHONE_MAX,
        windowMs: ORDERS_PHONE_WINDOW_MS,
      });
      if (!phoneLimit.allowed) {
        return NextResponse.json(
          { error: 'Ya tienes varias reservas recientes con este WhatsApp. Espera unos minutos o escríbenos.' },
          { status: 429, headers: { 'Retry-After': String(phoneLimit.retryAfterSeconds) } }
        );
      }
    }

    const deviceInfo = summarizeUserAgent(req.headers.get('user-agent'));
    const result = await createOrderAtomic({ ...body, deviceInfo });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : 'Error creando la reserva.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
