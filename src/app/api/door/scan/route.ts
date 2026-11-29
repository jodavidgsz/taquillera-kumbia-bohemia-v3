import { NextResponse } from 'next/server';
import { requireDoorOrAdmin } from '@/lib/auth';
import { lookupOrderForDoor } from '@/lib/db';

export async function POST(req: Request) {
  if (!(await requireDoorOrAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { eventId?: string; query?: string };
    if (!body.eventId || !body.query) {
      return NextResponse.json({ error: 'Falta evento o código.' }, { status: 400 });
    }
    const order = await lookupOrderForDoor(body.eventId, body.query);
    if (!order) {
      return NextResponse.json(
        { error: 'QR O CÓDIGO NO RECONOCIDO PARA ESTE EVENTO.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ order });
  } catch {
    return NextResponse.json({ error: 'Error buscando boleta.' }, { status: 500 });
  }
}
