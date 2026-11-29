import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import {
  createOrderAtomic,
  DomainError,
  listOrders,
  type CreateOnlineOrderInput,
} from '@/lib/db';
import type { OrderStatus } from '@/lib/types';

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
    const body = (await req.json()) as CreateOnlineOrderInput & { _honey?: string };
    if (body._honey && body._honey.trim() !== '') {
      return NextResponse.json({ error: 'Solicitud rechazada.' }, { status: 400 });
    }
    const result = await createOrderAtomic(body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : 'Error creando la reserva.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
