import { NextResponse } from 'next/server';
import { requireDoorOrAdmin } from '@/lib/auth';
import { createDoorSaleOrder, DomainError } from '@/lib/db';

export async function POST(req: Request) {
  if (!(await requireDoorOrAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as {
      eventId: string;
      buyerName?: string;
      quantity: number;
      unitPriceCop: number;
      paymentMethod: 'DOOR_CASH' | 'DOOR_TRANSFER';
      notes?: string;
    };
    const order = await createDoorSaleOrder(body);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : 'Error registrando venta en puerta.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
