import { NextResponse } from 'next/server';
import { requireDoorOrAdmin } from '@/lib/auth';
import { getEventById, listOrders } from '@/lib/db';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await requireDoorOrAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const { id } = await context.params;
  const event = await getEventById(id);
  if (!event) {
    return NextResponse.json({ error: 'Evento no encontrado.' }, { status: 404 });
  }
  const orders = await listOrders(id);
  return NextResponse.json({
    event: {
      id: event.id,
      title: event.title,
      dateIso: event.dateIso,
      venueName: event.venueName,
      capacity: event.capacity,
      tiers: event.tiers,
      questions: event.questions,
      stats: {
        occupiedSpots: event.stats.occupiedSpots,
        availableSpots: event.stats.availableSpots,
        approvedSpots: event.stats.approvedSpots,
        checkedInSpots: event.stats.checkedInSpots,
      },
    },
    orders: orders.filter((o) => o.status !== 'CANCELLED'),
  });
}
