import { NextResponse } from 'next/server';
import { getCurrentRole, requireDoorOrAdmin } from '@/lib/auth';
import { applyCheckinDelta, DomainError } from '@/lib/db';

export async function POST(req: Request) {
  if (!(await requireDoorOrAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const role = await getCurrentRole();
    const actorLabel = role === 'ADMIN' ? 'Admin' : 'Puerta';
    const body = (await req.json()) as { orderId?: string; delta?: number };
    if (!body.orderId || !body.delta) {
      return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 });
    }
    const order = await applyCheckinDelta(body.orderId, body.delta, actorLabel);
    return NextResponse.json({ order });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : 'Error registrando ingreso.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
