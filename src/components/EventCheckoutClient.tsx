'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { EventWithStats, OrderItem } from '@/lib/types';
import {
  buildBuyerToOrgWhatsappUrl,
  formatCop,
  formatEventDate,
  getPublicCapacityDisplay,
} from '@/lib/format';
import { playSuccessChime } from '@/lib/audio';
import { trackOrderActivity } from '@/lib/activityClient';
import KumbiaShowcase from '@/components/KumbiaShowcase';

interface Props {
  initialEvent: EventWithStats;
}

export default function EventCheckoutClient({ initialEvent }: Props) {
  const [event, setEvent] = useState<EventWithStats>(initialEvent);
  const activeTiers = event.tiers.filter((t) => t.active);
  const [selectedTierId, setSelectedTierId] = useState<string>(activeTiers[0]?.id || '');
  const [quantity, setQuantity] = useState<number>(1);
  const [voluntaryAmount, setVoluntaryAmount] = useState<string>(
    String(activeTiers[0]?.priceCop || 15000)
  );
  const [buyerName, setBuyerName] = useState('');
  const [buyerWhatsapp, setBuyerWhatsapp] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [honey, setHoney] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState<OrderItem | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const selectedTier = activeTiers.find((t) => t.id === selectedTierId) || activeTiers[0];
  const maxAllowed = Math.max(
    1,
    Math.min(selectedTier?.maxPerOrder || 6, event.stats.availableSpots)
  );

  const computedTotal = !selectedTier
    ? 0
    : selectedTier.pricingMode === 'FREE'
    ? 0
    : selectedTier.pricingMode === 'VOLUNTARY'
    ? Math.max(0, Number(voluntaryAmount) || 0)
    : selectedTier.priceCop * quantity;

  const isClosed = event.status !== 'PUBLISHED' || event.stats.availableSpots <= 0;
  const pubCap = getPublicCapacityDisplay(event.stats.occupiedSpots, event.capacity);
  const isKumbia =
    event.slug === '5-diciembre' ||
    event.title.toLowerCase().includes('kumbia bohemia');

  async function copyText(key: string, text: string, activityDetail?: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
      if (createdOrder) {
        trackOrderActivity(
          createdOrder.qrToken,
          key === 'total' ? 'COPIED_AMOUNT' : 'COPIED_ACCOUNT',
          activityDetail || ''
        );
      }
    } catch {
      // fallback ignored
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTier || submitting) return;
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: event.id,
          tierId: selectedTier.id,
          quantity,
          voluntaryAmountCop:
            selectedTier.pricingMode === 'VOLUNTARY'
              ? Number(voluntaryAmount) || 0
              : undefined,
          buyerName,
          buyerWhatsapp,
          buyerEmail,
          answers,
          _honey: honey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudo completar la reserva.');
        return;
      }
      playSuccessChime();
      setEvent(data.event);
      setCreatedOrder(data.order);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError('Error de conexión. Intenta nuevamente.');
    } finally {
      setSubmitting(false);
    }
  }

  // STEP 3: CONFIRMATION / PAYMENT HANDOFF
  if (createdOrder) {
    const isApproved = createdOrder.status === 'APPROVED';
    const waUrl = buildBuyerToOrgWhatsappUrl(event, createdOrder);

    return (
      <div className="brutalist-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span className={isApproved ? 'badge badge--green' : 'badge badge--amber'}>
            {isApproved ? '● INSCRIPCIÓN CONFIRMADA' : '● RESERVA APARTADA · FALTA PAGO'}
          </span>
          <span className="label" style={{ color: 'var(--white)' }}>
            ORDEN #{createdOrder.code}
          </span>
        </div>

        <h1 className="title-md" style={{ marginTop: '1rem' }}>
          {isApproved ? '¡YA TIENES TU BOLETA LISTA!' : 'ÚLTIMO PASO: TRANSFIERE Y MANDA EL COMPROBANTE'}
        </h1>

        <p className="prose-mono" style={{ marginTop: '0.65rem' }}>
          {isApproved
            ? `Tus ${createdOrder.quantity} cupo(s) para ${event.title} quedaron confirmados al instante.`
            : `Apartamos tus ${createdOrder.quantity} cupo(s) a nombre de ${createdOrder.buyerName}. Realiza la transferencia directa (0% comisión) y envíanos la captura por WhatsApp para recibir tu boleta con QR.`}
        </p>

        {isApproved ? (
          <div style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <Link href={`/boleta/${createdOrder.qrToken}`} className="btn btn--red btn--full">
              [ ABRIR Y DESCARGAR MI BOLETA CON QR ]
            </Link>
          </div>
        ) : (
          <>
            <hr className="hr-dashed" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="label">TOTAL EXACTO A TRANSFERIR</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span className="title-md" style={{ color: 'var(--red)' }}>
                  {formatCop(createdOrder.totalCop)}
                </span>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => copyText('total', String(createdOrder.totalCop))}
                >
                  {copiedKey === 'total' ? '[ ✓ COPIADO ]' : '[ COPIAR VALOR ]'}
                </button>
              </div>
            </div>

            {event.effectivePaymentQrUrl && (
              <div style={{ margin: '1.25rem 0', textAlign: 'center' }}>
                <div
                  style={{
                    background: '#fff',
                    padding: '0.85rem',
                    display: 'inline-block',
                    border: '2px solid var(--white)',
                  }}
                >
                  <img
                    src={event.effectivePaymentQrUrl}
                    alt="QR de pago"
                    style={{ maxWidth: '220px', maxHeight: '220px', display: 'block' }}
                  />
                </div>
                <div className="label" style={{ display: 'block', marginTop: '0.5rem' }}>
                  ESCANEA ESTE QR DESDE TU APP BANCARIA (BRE-B / BBVA / NEQUI / BANCOLOMBIA)
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
              {event.effectivePaymentAccounts.map((acc, i) => (
                <div
                  key={`${acc.label}-${i}`}
                  className="panel-card"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div className="label" style={{ color: 'var(--red)' }}>
                      {acc.label}
                    </div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.05rem', fontWeight: 700, marginTop: '0.2rem' }}>
                      {acc.value}
                    </div>
                    {acc.holder && (
                      <div className="label" style={{ fontSize: '0.62rem', marginTop: '0.15rem' }}>
                        TITULAR: {acc.holder}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => copyText(`acc-${i}`, acc.value, acc.label)}
                  >
                    {copiedKey === `acc-${i}` ? '[ ✓ COPIADO ]' : '[ COPIAR ]'}
                  </button>
                </div>
              ))}
            </div>

            <div style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <a
                href={waUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn--red btn--full"
                style={{ padding: '1rem' }}
                onClick={() => trackOrderActivity(createdOrder.qrToken, 'OPENED_WHATSAPP')}
              >
                [ ENVIAR COMPROBANTE POR WHATSAPP ]
              </a>
              <Link href={`/boleta/${createdOrder.qrToken}`} className="btn btn--full">
                [ VER ESTADO DE MI BOLETA #{createdOrder.code} ]
              </Link>
            </div>
          </>
        )}
      </div>
    );
  }

  // STEPS 1 & 2: EVENT DETAILS + SELECTION + QUESTIONNAIRE
  return (
    <div>
      <header style={{ marginBottom: '1.75rem' }}>
        {isKumbia ? (
          <div className="ornament-rule ornament-rule--left">
            <span>★ POETAS RENACIDXS PRESENTA ★</span>
          </div>
        ) : (
          <div className="divider" />
        )}
        <span className="label" style={isKumbia ? { color: 'var(--parchment)' } : undefined}>
          {formatEventDate(event.dateIso)}
        </span>
        <h1
          className={isKumbia ? 'title-gothic title-gothic--xl' : 'title-lg'}
          style={{ marginTop: '0.5rem' }}
        >
          {event.title}
        </h1>
        {event.subtitle && (
          <p
            className="label"
            style={{
              color: isKumbia ? 'var(--gold)' : 'var(--red)',
              marginTop: '0.45rem',
              fontWeight: 700,
              letterSpacing: '0.15em',
            }}
          >
            {isKumbia ? `✦ ${event.subtitle}` : event.subtitle}
          </p>
        )}
        <div style={{ marginTop: '0.85rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span className="badge">{event.venueName}</span>
          {event.venueAddress && <span className="badge">{event.venueAddress}</span>}
          <span className={!pubCap.isSoldOut ? 'badge badge--green' : 'badge badge--red'}>
            {!pubCap.isSoldOut
              ? `QUEDAN ${pubCap.available} DE ${pubCap.capacity} CUPOS`
              : 'AFORO AGOTADO'}
          </span>
        </div>

        {event.posterUrl && (
          <div
            style={{
              marginTop: '1.25rem',
              border: isKumbia ? '2px solid var(--gold)' : '1px solid rgba(255,255,255,0.2)',
              boxShadow: isKumbia ? '8px 8px 0 var(--wine-bright)' : undefined,
              background: 'var(--wine-deep)',
              overflow: 'hidden',
              maxWidth: isKumbia ? '460px' : '100%',
            }}
          >
            <img
              src={event.posterUrl}
              alt={event.title}
              style={{ width: '100%', height: 'auto', display: 'block' }}
            />
          </div>
        )}

        {isKumbia && (
          <div className="poetry-callout" style={{ marginTop: '1.25rem' }}>
            <div className="poetry-callout__title">
              ✦ CON SECCIÓN DE POESÍA EN VIVO
            </div>
            <p className="poetry-callout__text">
              Recita tus versos mientras suenan cumbias selectas. Durante la noche habrá micrófono abierto para poemas sobre cumbias instrumentales.
            </p>
          </div>
        )}

        {event.description && (
          <p className="prose-mono" style={{ marginTop: '1.15rem' }}>
            {event.description}
          </p>
        )}
      </header>

      {isClosed ? (
        <div className="brutalist-box">
          <h2 className="title-md" style={{ color: 'var(--red)' }}>
            {event.stats.availableSpots <= 0 ? 'AFORO AGOTADO' : 'INSCRIPCIONES PAUSADAS'}
          </h2>
          <p className="prose-mono" style={{ marginTop: '0.6rem' }}>
            En este momento no hay cupos disponibles en línea. Escríbenos por WhatsApp si deseas
            consultar lista de espera.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="brutalist-box brutalist-form">
          <input
            type="text"
            value={honey}
            onChange={(e) => setHoney(e.target.value)}
            style={{ display: 'none' }}
            tabIndex={-1}
            autoComplete="off"
          />

          <div>
            <span className="label" style={{ color: 'var(--red)' }}>
              {activeTiers.length === 1
                ? 'PASO 1 · TU ENTRADA EN PREVENTA'
                : 'PASO 1 · ELIGE TU ENTRADA Y CANTIDAD'}
            </span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginTop: '0.75rem' }}>
              {activeTiers.map((tier) => {
                const isSelected = selectedTier?.id === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    className={`tier-option ${isSelected ? 'tier-option--selected' : ''}`}
                    onClick={() => {
                      setSelectedTierId(tier.id);
                      if (tier.pricingMode === 'VOLUNTARY') {
                        setVoluntaryAmount(String(tier.priceCop || tier.minAmountCop || 10000));
                      }
                      setQuantity((q) => Math.min(q, Math.min(tier.maxPerOrder || 6, event.stats.availableSpots)));
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 900, fontSize: '0.95rem' }}>{tier.name}</div>
                      {tier.description && (
                        <div className="prose-mono" style={{ fontSize: '0.75rem', opacity: 0.72, marginTop: '0.2rem' }}>
                          {tier.description}
                        </div>
                      )}
                    </div>
                    <div className="ticket-price" style={{ whiteSpace: 'nowrap' }}>
                      {tier.pricingMode === 'FREE'
                        ? 'GRATIS'
                        : tier.pricingMode === 'VOLUNTARY'
                        ? 'VOLUNTARIO'
                        : formatCop(tier.priceCop)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <span className="label">CANTIDAD DE BOLETAS</span>
              <div className="prose-mono" style={{ fontSize: '0.72rem', opacity: 0.65 }}>
                {quantity > 1
                  ? 'Recibirás 1 solo QR grupal válido por todas tus entradas.'
                  : '1 código QR digital.'}
              </div>
            </div>
            <div className="qty-stepper">
              <button
                type="button"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                -
              </button>
              <span>{quantity}</span>
              <button
                type="button"
                disabled={quantity >= maxAllowed}
                onClick={() => setQuantity((q) => Math.min(maxAllowed, q + 1))}
              >
                +
              </button>
            </div>
          </div>

          {selectedTier?.pricingMode === 'VOLUNTARY' && (
            <div className="form-group">
              <label htmlFor="voluntary-amount">
                TU APORTE TOTAL EN PESOS COP{' '}
                {selectedTier.minAmountCop ? `(MÍNIMO ${formatCop(selectedTier.minAmountCop)})` : ''}
              </label>
              <input
                id="voluntary-amount"
                type="number"
                min={selectedTier.minAmountCop || 0}
                step={1000}
                required
                value={voluntaryAmount}
                onChange={(e) => setVoluntaryAmount(e.target.value)}
              />
            </div>
          )}

          <hr className="hr-dashed" style={{ margin: '0.25rem 0' }} />

          <span className="label" style={{ color: 'var(--red)' }}>
            PASO 2 · TUS DATOS E INSCRIPCIÓN
          </span>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="buyer-name">NOMBRE COMPLETO *</label>
              <input
                id="buyer-name"
                type="text"
                required
                minLength={3}
                placeholder="Tu nombre y apellido"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="buyer-wa">WHATSAPP (10 DÍGITOS) *</label>
              <input
                id="buyer-wa"
                type="tel"
                required
                placeholder="Ej: 3001234567"
                value={buyerWhatsapp}
                onChange={(e) => setBuyerWhatsapp(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="buyer-email">CORREO ELECTRÓNICO (OPCIONAL)</label>
            <input
              id="buyer-email"
              type="email"
              placeholder="tu@correo.com"
              value={buyerEmail}
              onChange={(e) => setBuyerEmail(e.target.value)}
            />
          </div>

          {event.questions.map((q) => (
            <div key={q.id} className="form-group">
              <label htmlFor={`q-${q.id}`}>
                {q.label} {q.required ? '*' : '(OPCIONAL)'}
              </label>
              {q.type === 'boolean' ? (
                <select
                  id={`q-${q.id}`}
                  required={q.required}
                  value={answers[q.id] || ''}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                >
                  <option value="">Selecciona una opción</option>
                  <option value="Sí">Sí</option>
                  <option value="No">No</option>
                </select>
              ) : q.type === 'select' ? (
                <select
                  id={`q-${q.id}`}
                  required={q.required}
                  value={answers[q.id] || ''}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                >
                  <option value="">Selecciona una opción</option>
                  {(q.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`q-${q.id}`}
                  type="text"
                  required={q.required}
                  placeholder="Tu respuesta"
                  value={answers[q.id] || ''}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                />
              )}
            </div>
          ))}

          {error && <div className="alert-box alert-box--error">{error}</div>}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: '0.5rem',
              borderTop: 'var(--border)',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <div>
              <span className="label">TOTAL</span>
              <div className="title-md">
                {computedTotal === 0 ? 'GRATIS' : formatCop(computedTotal)}
              </div>
            </div>
            <button type="submit" disabled={submitting} className={isKumbia ? 'btn btn--gold' : 'btn btn--red'}>
              {submitting
                ? '[ RESERVANDO... ]'
                : computedTotal === 0
                ? '[ CONFIRMAR INSCRIPCIÓN ]'
                : '[ CONTINUAR AL PAGO ]'}
            </button>
          </div>
        </form>
      )}

      {isKumbia && (
        <section style={{ marginTop: '2.75rem' }}>
          <KumbiaShowcase compact />
        </section>
      )}
    </div>
  );
}
