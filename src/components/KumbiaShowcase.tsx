'use client';

import { useState } from 'react';

export const KUMBIA_POSTERS = [
  {
    src: '/events/kumbia-bohemia/poster.jpg',
    label: 'AFICHE OFICIAL',
    tag: '01 / CARTEL',
    alt: 'Kumbia Bohemia Vol. 3 — Fiesta de cumbia + velada de poesía, 5 de diciembre en Clorofila Taller, Bello',
  },
  {
    src: '/events/kumbia-bohemia/programacion.jpg',
    label: 'PROGRAMACIÓN',
    tag: '02 / HORARIOS',
    alt: 'Programación por horarios de Kumbia Bohemia Vol. 3: Pablo Arango, El Insobornable, Caoscarolina, Zykh y La Buha Despierta',
  },
  {
    src: '/events/kumbia-bohemia/portada-renacidxs.jpg',
    label: 'POETAS RENACIDXS',
    tag: '03 / IDENTIDAD',
    alt: 'Poetas Renacidxs presenta Kumbia Bohemia Vol. 3 — Cumbia, Poesía, Renacimiento',
  },
] as const;

export const KUMBIA_SCHEDULE = [
  { time: '7:30 PM – 8:30 PM', artist: 'Pablo Arango' },
  { time: '8:30 PM – 9:30 PM', artist: 'El Insobornable' },
  { time: '9:30 PM – 11:00 PM', artist: 'Caoscarolina' },
  { time: '11:00 PM – 12:30 AM', artist: 'Zykh' },
  { time: '12:30 AM – ???', artist: 'La Buha Despierta' },
] as const;

interface Props {
  compact?: boolean;
}

export default function KumbiaShowcase({ compact = false }: Props) {
  const [activePoster, setActivePoster] = useState<(typeof KUMBIA_POSTERS)[number] | null>(null);

  return (
    <>
      <div className={compact ? '' : 'kumbia-showcase'}>
        <div className={compact ? '' : 'container'}>
          <div className={compact ? '' : 'kumbia-showcase-grid'}>
            <div>
              <div className="ornament-rule ornament-rule--left">
                <span>✦ 5 DE DICIEMBRE · CLOROFILA TALLER, BELLO ✦</span>
              </div>
              <h2 className="title-gothic title-gothic--lg">Programación</h2>
              <p className="prose-mono" style={{ marginTop: '0.55rem', maxWidth: '52ch' }}>
                Cinco selecciones musicales en vivo para bailar y recitar toda la noche en Av. 32 # 57-26, Bello.
              </p>

              <div className="schedule-list">
                {KUMBIA_SCHEDULE.map((slot) => (
                  <div key={slot.artist} className="schedule-row">
                    <div className="schedule-row__time">{slot.time}</div>
                    <div className="schedule-row__artist">{slot.artist}</div>
                  </div>
                ))}
              </div>

              <div className="poetry-callout poetry-callout--parchment" style={{ marginTop: '1.25rem' }}>
                <p className="poetry-callout__text">
                  ✦ Durante la noche: micrófono abierto para poemas sobre cumbias instrumentales ✦
                </p>
              </div>
            </div>

            {!compact && (
              <div className="brand-medallion-card">
                <img
                  src="/events/kumbia-bohemia/portada-renacidxs.jpg"
                  alt="Poetas Renacidxs — Kumbia Bohemia Vol. 3"
                />
                <div className="brand-medallion-card__foot">
                  ★ CUMBIA · POESÍA · RENACIMIENTO ★
                </div>
              </div>
            )}
          </div>

          <div style={{ marginTop: compact ? '1.5rem' : '2.75rem' }}>
            <div className="ornament-rule">
              <span>✦ PIEZAS OFICIALES DEL EVENTO · TOCA PARA AMPLIAR ✦</span>
            </div>
            <div className="poster-gallery">
              {KUMBIA_POSTERS.map((poster) => (
                <button
                  key={poster.src}
                  type="button"
                  className="poster-card"
                  onClick={() => setActivePoster(poster)}
                >
                  <div className="poster-card__img-wrap">
                    <img src={poster.src} alt={poster.alt} />
                  </div>
                  <div className="poster-card__caption">
                    <span>{poster.label}</span>
                    <span>{poster.tag} ↗</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {activePoster && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={activePoster.label}
          onClick={() => setActivePoster(null)}
        >
          <div
            className="modal-content"
            style={{ width: '640px', borderColor: 'var(--gold)', background: 'var(--wine-deep)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header" style={{ borderBottomColor: 'var(--gold-border)' }}>
              <div>
                <span className="label" style={{ color: 'var(--gold)' }}>
                  {activePoster.tag}
                </span>
                <div className="title-gothic title-gothic--md" style={{ marginTop: '0.2rem' }}>
                  {activePoster.label}
                </div>
              </div>
              <button
                type="button"
                className="modal-close"
                style={{ color: 'var(--gold)' }}
                onClick={() => setActivePoster(null)}
                aria-label="Cerrar vista ampliada"
              >
                ✕
              </button>
            </div>
            <img src={activePoster.src} alt={activePoster.alt} className="lightbox-img" />
          </div>
        </div>
      )}
    </>
  );
}
