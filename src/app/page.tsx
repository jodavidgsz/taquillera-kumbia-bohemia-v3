import Image from 'next/image';
import Link from 'next/link';
import { listEvents } from '@/lib/db';
import { formatCop, formatEventDate, getPublicCapacityDisplay } from '@/lib/format';
import type { EventWithStats } from '@/lib/types';
import KumbiaShowcase from '@/components/KumbiaShowcase';

export const dynamic = 'force-dynamic';

function getLowestPriceLabel(event: EventWithStats): string {
  const activeTiers = event.tiers.filter((t) => t.active);
  if (activeTiers.length === 0) return 'POR DEFINIR';
  if (activeTiers.some((t) => t.pricingMode === 'FREE')) return 'ENTRADA LIBRE';
  const fixedPrices = activeTiers
    .filter((t) => t.pricingMode === 'FIXED')
    .map((t) => t.priceCop);
  if (fixedPrices.length > 0) {
    const min = Math.min(...fixedPrices);
    return fixedPrices.length > 1 ? `DESDE ${formatCop(min)}` : formatCop(min);
  }
  return 'APORTE VOLUNTARIO';
}

export default async function HomePage() {
  const events = await listEvents(false);
  const featured = events.find((e) => e.isFeatured) || events[0] || null;
  const others = featured ? events.filter((e) => e.id !== featured.id) : [];
  const isKumbiaFeatured =
    featured &&
    (featured.slug === '5-diciembre' ||
      featured.title.toLowerCase().includes('kumbia bohemia'));

  return (
    <div>
      {featured ? (
        <section className="hero-featured">
          <div className="container">
            <div className="hero-grid">
              <div>
                <div className="ornament-rule ornament-rule--left">
                  <span>★ POETAS RENACIDXS PRESENTA ★</span>
                </div>
                <span className="label" style={{ color: 'var(--parchment)' }}>
                  PRÓXIMO EVENTO · {formatEventDate(featured.dateIso)}
                </span>
                <h1
                  className={isKumbiaFeatured ? 'title-gothic title-gothic--xl' : 'title-lg'}
                  style={{ marginTop: '0.65rem' }}
                >
                  {featured.title}
                </h1>
                {featured.subtitle && (
                  <p
                    className="label"
                    style={{
                      color: isKumbiaFeatured ? 'var(--parchment)' : 'var(--red)',
                      marginTop: '0.65rem',
                      fontWeight: 700,
                      letterSpacing: '0.16em',
                    }}
                  >
                    ✦ {featured.subtitle}
                  </p>
                )}

                {isKumbiaFeatured ? (
                  <>
                    <div className="price-strip" style={{ maxWidth: '460px' }}>
                      <div className="price-strip__item">
                        <span className="price-strip__tag">PREVENTA</span>
                        <span className="price-strip__val">10K</span>
                      </div>
                      <div className="price-strip__item">
                        <span className="price-strip__tag">PUERTA</span>
                        <span className="price-strip__val">16K</span>
                      </div>
                      <div className="price-strip__item">
                        <span className="price-strip__tag">DESPUÉS 10PM</span>
                        <span className="price-strip__val">20K</span>
                      </div>
                    </div>

                    <div className="poetry-callout" style={{ maxWidth: '460px' }}>
                      <div className="poetry-callout__title">
                        ✦ CON SECCIÓN DE POESÍA EN VIVO
                      </div>
                      <p className="poetry-callout__text">
                        Recita tus versos mientras suenan cumbias selectas. {featured.venueAddress || featured.venueName}.
                      </p>
                    </div>
                  </>
                ) : (
                  featured.description && (
                    <p className="prose-mono" style={{ marginTop: '1.1rem', maxWidth: '54ch' }}>
                      {featured.description}
                    </p>
                  )
                )}

                {(() => {
                  const pubCap = getPublicCapacityDisplay(
                    featured.stats.occupiedSpots,
                    featured.capacity
                  );
                  return (
                    <div className="capacity-bar" style={{ maxWidth: '460px' }}>
                      <div className="capacity-bar__meta">
                        <span>{featured.venueName}</span>
                        <span style={{ color: 'var(--gold)' }}>
                          {!pubCap.isSoldOut
                            ? `QUEDAN ${pubCap.available} DE ${pubCap.capacity} CUPOS`
                            : 'AFORO AGOTADO'}
                        </span>
                      </div>
                      <div className="capacity-bar__track">
                        <div
                          className="capacity-bar__fill"
                          style={{
                            background: 'linear-gradient(90deg, var(--red), var(--gold))',
                            width: `${pubCap.fillPercent}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })()}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center', marginTop: '1.5rem' }}>
                  <Link href={`/e/${featured.slug}`} className="btn btn--gold">
                    [ {featured.stats.availableSpots > 0 ? 'RESERVAR BOLETA' : 'VER DETALLES'} ]
                  </Link>
                  <span className="ticket-price" style={{ color: 'var(--parchment)' }}>
                    {getLowestPriceLabel(featured)}
                  </span>
                </div>
              </div>

              <div className="hero-poster-frame">
                {featured.posterUrl ? (
                  <Image
                    src={featured.posterUrl}
                    alt={featured.title}
                    fill
                    sizes="(max-width: 900px) 100vw, 480px"
                    priority
                  />
                ) : (
                  <div className="poster-fallback">
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span className="label">POETAS RENACIDXS</span>
                      <span className="badge badge--red">0% COMISIÓN</span>
                    </div>
                    <div>
                      <div className="divider" />
                      <div className="title-md">{featured.title}</div>
                      <p className="label" style={{ marginTop: '0.5rem' }}>
                        {formatEventDate(featured.dateIso)}
                      </p>
                    </div>
                    <div className="label" style={{ color: 'rgba(255,255,255,0.4)' }}>
                      MEDELLÍN · VALLE DE ABURRÁ
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="container">
          <div className="brutalist-box" style={{ maxWidth: '600px', margin: '3rem auto' }}>
            <div className="divider" />
            <h2 className="title-md">SIN EVENTOS PUBLICADOS AÚN</h2>
            <p className="prose-mono" style={{ marginTop: '0.75rem' }}>
              Pronto anunciaremos nuestra próxima fecha cultural. Si haces parte del equipo,
              ingresa al panel de administración para publicar un evento.
            </p>
            <div style={{ marginTop: '1.25rem' }}>
              <Link href="/admin" className="btn btn--solid">
                [ IR AL PANEL ADMIN ]
              </Link>
            </div>
          </div>
        </section>
      )}

      {isKumbiaFeatured && <KumbiaShowcase />}

      {events.length > 0 && (
        <section className="container">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '1rem', flexWrap: 'wrap' }}>
            <div>
              <div className="divider" />
              <span className="label">CARTELERA CULTURAL</span>
              <h2 className="title-md" style={{ marginTop: '0.35rem' }}>
                {others.length > 0 ? 'TODOS LOS EVENTOS ACTIVOS' : 'EVENTO EN CARTELERA'}
              </h2>
            </div>
            <span className="label">TRANSFERENCIA DIRECTA · BOLETA QR POR WHATSAPP</span>
          </div>

          <div className="events-grid">
            {events.map((evt, idx) => {
              const cardCap = getPublicCapacityDisplay(evt.stats.occupiedSpots, evt.capacity);
              return (
                <article key={evt.id} className="ticket-card ticket-card--interactive">
                  <div className="ticket-header">
                    <span>EVT-{String(idx + 1).padStart(3, '0')}</span>
                    <span>
                      {evt.status === 'PAUSED'
                        ? 'PAUSADO'
                        : cardCap.isSoldOut
                        ? 'AGOTADO'
                        : `${cardCap.available} CUPOS LIBRES`}
                    </span>
                  </div>
                  <div className="ticket-image-container">
                    {evt.posterUrl ? (
                      <Image
                        src={evt.posterUrl}
                        alt={evt.title}
                        fill
                        sizes="(max-width: 768px) 100vw, 360px"
                        className="ticket-image"
                      />
                    ) : (
                      <div className="poster-fallback">
                        <span className="label">POETAS RENACIDXS</span>
                        <span className="label" style={{ color: 'var(--red)' }}>
                          {formatEventDate(evt.dateIso)}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="ticket-body">
                    <h3 className="ticket-title">{evt.title}</h3>
                    <div className="ticket-meta">
                      <p>
                        <span>FECHA:</span>
                        <span>{formatEventDate(evt.dateIso)}</span>
                      </p>
                      <p>
                        <span>LUGAR:</span>
                        <span>{evt.venueName}</span>
                      </p>
                      <p>
                        <span>AFORO:</span>
                        <span>
                          {cardCap.occupied} / {cardCap.capacity}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="ticket-footer">
                    <span className="ticket-price">{getLowestPriceLabel(evt)}</span>
                    <Link href={`/e/${evt.slug}`} className="btn btn--sm">
                      [ INSCRIBIRME ]
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
