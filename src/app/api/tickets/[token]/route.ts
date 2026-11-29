import { NextResponse } from 'next/server';
import { getTicketPublicView } from '@/lib/db';

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const data = await getTicketPublicView(token);
  if (!data) {
    return NextResponse.json({ error: 'Boleta no encontrada.' }, { status: 404 });
  }
  return NextResponse.json(data);
}
