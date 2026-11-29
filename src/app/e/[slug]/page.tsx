import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getEventBySlug } from '@/lib/db';
import { formatEventDate } from '@/lib/format';
import EventCheckoutClient from '@/components/EventCheckoutClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata(context: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await context.params;
  const event = await getEventBySlug(slug);
  if (!event) {
    return { title: 'Evento no encontrado · Poetas Renacidxs' };
  }
  const desc = `${formatEventDate(event.dateIso)} · ${event.venueName}. ${event.description}`.slice(
    0,
    180
  );
  return {
    title: `${event.title} · POETAS RENACIDXS`,
    description: desc,
    openGraph: {
      title: `${event.title} · POETAS RENACIDXS`,
      description: desc,
      images: event.posterUrl ? [event.posterUrl] : undefined,
    },
  };
}

export default async function EventPage(context: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await context.params;
  const event = await getEventBySlug(slug);
  if (!event) notFound();

  return (
    <div className="container container--narrow">
      <div style={{ marginBottom: '1.25rem' }}>
        <Link href="/" className="label" style={{ color: 'rgba(255,255,255,0.65)' }}>
          ← VOLVER A LA CARTELERA
        </Link>
      </div>
      <EventCheckoutClient initialEvent={event} />
    </div>
  );
}
