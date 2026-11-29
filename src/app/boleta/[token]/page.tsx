import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTicketPublicView } from '@/lib/db';
import TicketCardClient from '@/components/TicketCardClient';

export const dynamic = 'force-dynamic';

export default async function TicketPage(context: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await context.params;
  const data = await getTicketPublicView(token);
  if (!data) notFound();

  return (
    <div className="container container--narrow">
      <div style={{ marginBottom: '1.25rem', textAlign: 'center' }}>
        <Link href={`/e/${data.event.slug}`} className="label">
          ← VOLVER AL EVENTO
        </Link>
      </div>
      <TicketCardClient initialData={data} />
    </div>
  );
}
