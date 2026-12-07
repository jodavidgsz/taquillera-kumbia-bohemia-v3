import { NextResponse } from 'next/server';
import { requireDoorOrAdmin } from '@/lib/auth';
import { lookupOrderForDoorDetailed } from '@/lib/db';

export async function POST(req: Request) {
  if (!(await requireDoorOrAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { eventId?: string; query?: string };
    if (!body.eventId || !body.query) {
      return NextResponse.json({ error: 'Falta evento o código.' }, { status: 400 });
    }
    const result = await lookupOrderForDoorDetailed(body.eventId, body.query);
    if (result.kind === 'WRONG_EVENT') {
      return NextResponse.json(
        {
          error: `ESTA BOLETA PERTENECE A OTRO EVENTO: "${result.eventTitle}". Cambia el evento seleccionado arriba.`,
          wrongEventId: result.eventId,
        },
        { status: 409 }
      );
    }
    if (result.kind === 'NOT_FOUND') {
      const raw = body.query.trim();
      const preview = raw.length > 28 ? `${raw.slice(0, 28)}…` : raw;
      return NextResponse.json(
        { error: `QR O CÓDIGO NO RECONOCIDO PARA ESTE EVENTO (Leído: "${preview}").` },
        { status: 404 }
      );
    }
    return NextResponse.json({ order: result.order });
  } catch {
    return NextResponse.json({ error: 'Error buscando boleta.' }, { status: 500 });
  }
}
