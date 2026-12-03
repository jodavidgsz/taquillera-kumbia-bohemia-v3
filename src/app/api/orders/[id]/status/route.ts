import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { DomainError, updateOrderStatus } from '@/lib/db';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const body = (await req.json()) as { action?: 'APPROVE' | 'CANCEL'; reason?: string };
    if (body.action !== 'APPROVE' && body.action !== 'CANCEL') {
      return NextResponse.json({ error: 'Acción inválida.' }, { status: 400 });
    }
    const order = await updateOrderStatus(id, body.action, body.reason, 'Admin');
    return NextResponse.json(order);
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : 'Error actualizando estado.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
