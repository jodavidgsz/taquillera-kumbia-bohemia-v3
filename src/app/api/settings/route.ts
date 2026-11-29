import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getOrgSettings, updateOrgSettings } from '@/lib/db';
import type { OrgSettings } from '@/lib/types';

export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const settings = await getOrgSettings();
  return NextResponse.json(settings);
}

export async function PATCH(req: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as OrgSettings;
    const updated = await updateOrgSettings(body);
    return NextResponse.json(updated);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error actualizando ajustes.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
