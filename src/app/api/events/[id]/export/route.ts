import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { buildEventCsv, DomainError } from '@/lib/db';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const { filename, csv } = await buildEventCsv(id);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const status = err instanceof DomainError ? err.status : 500;
    const msg = err instanceof Error ? err.message : 'Error generando CSV.';
    return NextResponse.json({ error: msg }, { status });
  }
}
