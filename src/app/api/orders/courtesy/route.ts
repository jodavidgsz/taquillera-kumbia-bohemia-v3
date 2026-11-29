import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { createCourtesyOrder, DomainError } from '@/lib/db';

export async function POST(req: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as {
      eventId: string;
      buyerName: string;
      buyerWhatsapp?: string;
      quantity: number;
      countsTowardCapacity: boolean;
      notes?: string;
    };
    const order = await createCourtesyOrder(body);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : 'Error creando cortesía.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
