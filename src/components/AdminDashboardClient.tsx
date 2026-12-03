'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  CustomQuestion,
  EventStatus,
  EventWithStats,
  OrderItem,
  OrgSettings,
  PaymentAccount,
  PricingMode,
  TicketTier,
} from '@/lib/types';
import {
  buildOrgToBuyerTicketWhatsappUrl,
  formatCop,
  formatEventDate,
  formatExactDateTime,
  formatPendingAge,
  toWhatsappNumber,
} from '@/lib/format';
import { playSuccessChime } from '@/lib/audio';
import OrderDetailModal from '@/components/OrderDetailModal';

interface Props {
  initialAuthorized: boolean;
}

function fileToCompressedDataUrl(file: File, maxDim = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Error leyendo archivo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen inválida'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function toDatetimeLocalValue(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

export default function AdminDashboardClient({ initialAuthorized }: Props) {
  const [authorized, setAuthorized] = useState(initialAuthorized);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(false);

  const [events, setEvents] = useState<EventWithStats[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [settings, setSettings] = useState<OrgSettings | null>(null);
  const [orderTab, setOrderTab] = useState<'PENDING' | 'APPROVED' | 'CANCELLED' | 'ALL'>('PENDING');
  const [approvedBanner, setApprovedBanner] = useState<OrderItem | null>(null);
  const [toast, setToast] = useState('');

  // Modals
  const [detailOrder, setDetailOrder] = useState<OrderItem | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState<OrderItem | null>(null);
  const [cancelReason, setCancelReason] = useState('No envió comprobante');
  const [editingEvent, setEditingEvent] = useState<EventWithStats | 'NEW' | null>(null);
  const [showCourtesy, setShowCourtesy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Courtesy form
  const [courtesyName, setCourtesyName] = useState('');
  const [courtesyWa, setCourtesyWa] = useState('');
  const [courtesyQty, setCourtesyQty] = useState(1);
  const [courtesyCountsCap, setCourtesyCountsCap] = useState(false);
  const [courtesyNotes, setCourtesyNotes] = useState('');

  // Settings form
  const [settingsForm, setSettingsForm] = useState<OrgSettings | null>(null);

  // Event editor form state
  const [evtForm, setEvtForm] = useState({
    id: '',
    title: '',
    slug: '',
    subtitle: '',
    description: '',
    dateLocal: '',
    venueName: '',
    venueAddress: '',
    posterUrl: '',
    capacity: 40,
    isFeatured: true,
    status: 'PUBLISHED' as EventStatus,
    whatsappOverride: '',
    paymentQrOverride: '',
    paymentAccountsOverride: [] as PaymentAccount[],
    tiers: [] as TicketTier[],
    questions: [] as CustomQuestion[],
  });

  const selectedEvent = events.find((e) => e.id === selectedEventId) || events[0] || null;

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [evRes, setRes] = await Promise.all([
        fetch('/api/events?all=1', { cache: 'no-store' }),
        fetch('/api/settings', { cache: 'no-store' }),
      ]);
      if (evRes.status === 401 || setRes.status === 401) {
        setAuthorized(false);
        return;
      }
      const evData = (await evRes.json()) as EventWithStats[];
      const setData = (await setRes.json()) as OrgSettings;
      setEvents(evData);
      setSettings(setData);
      const activeId =
        selectedEventId && evData.some((e) => e.id === selectedEventId)
          ? selectedEventId
          : evData[0]?.id || '';
      setSelectedEventId(activeId);

      if (activeId) {
        const ordRes = await fetch(`/api/orders?eventId=${encodeURIComponent(activeId)}`, {
          cache: 'no-store',
        });
        if (ordRes.ok) {
          setOrders(await ordRes.json());
        }
      } else {
        setOrders([]);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    if (authorized) {
      loadAll();
    }
  }, [authorized, loadAll]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'ADMIN', secret: password }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'Clave incorrecta.');
      return;
    }
    setPassword('');
    setAuthorized(true);
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAuthorized(false);
  }

  async function handleOrderAction(
    order: OrderItem,
    action: 'APPROVE' | 'CANCEL',
    reason?: string
  ) {
    if (action === 'CANCEL' && reason === undefined) {
      setCancelReason('No envió comprobante');
      setCancellingOrder(order);
      return;
    }
    const res = await fetch(`/api/orders/${order.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, reason }),
    });
    if (res.ok) {
      const updated = (await res.json()) as OrderItem;
      if (action === 'APPROVE') {
        playSuccessChime();
        setApprovedBanner(updated);
      } else {
        setCancellingOrder(null);
        showToast(`Reserva #${order.code} cancelada. Cupos liberados.`);
      }
      await loadAll();
    }
  }

  async function handleCourtesySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEvent) return;
    const res = await fetch('/api/orders/courtesy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: selectedEvent.id,
        buyerName: courtesyName,
        buyerWhatsapp: courtesyWa,
        quantity: courtesyQty,
        countsTowardCapacity: courtesyCountsCap,
        notes: courtesyNotes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Error creando cortesía');
      return;
    }
    setShowCourtesy(false);
    setCourtesyName('');
    setCourtesyWa('');
    setCourtesyQty(1);
    setCourtesyNotes('');
    setApprovedBanner(data);
    await loadAll();
  }

  function openEventEditor(target: EventWithStats | 'NEW') {
    setEditingEvent(target);
    if (target === 'NEW') {
      setEvtForm({
        id: '',
        title: '',
        slug: '',
        subtitle: '',
        description: '',
        dateLocal: '2026-12-05T19:00',
        venueName: '',
        venueAddress: '',
        posterUrl: '',
        capacity: 40,
        isFeatured: events.length === 0,
        status: 'PUBLISHED',
        whatsappOverride: '',
        paymentQrOverride: '',
        paymentAccountsOverride: [],
        tiers: [
          {
            id: `tier-${Date.now()}`,
            name: 'GENERAL',
            description: 'Entrada general',
            pricingMode: 'FIXED',
            priceCop: 20000,
            maxPerOrder: 6,
            active: true,
          },
        ],
        questions: [],
      });
    } else {
      setEvtForm({
        id: target.id,
        title: target.title,
        slug: target.slug,
        subtitle: target.subtitle,
        description: target.description,
        dateLocal: toDatetimeLocalValue(target.dateIso),
        venueName: target.venueName,
        venueAddress: target.venueAddress,
        posterUrl: target.posterUrl,
        capacity: target.capacity,
        isFeatured: target.isFeatured,
        status: target.status,
        whatsappOverride: target.whatsappOverride || '',
        paymentQrOverride: target.paymentQrOverride || '',
        paymentAccountsOverride: target.paymentAccountsOverride || [],
        tiers: target.tiers,
        questions: target.questions,
      });
    }
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    const dateIso = evtForm.dateLocal
      ? `${evtForm.dateLocal}:00-05:00`
      : new Date().toISOString();

    const payload = {
      title: evtForm.title,
      slug: evtForm.slug,
      subtitle: evtForm.subtitle,
      description: evtForm.description,
      dateIso,
      venueName: evtForm.venueName,
      venueAddress: evtForm.venueAddress,
      posterUrl: evtForm.posterUrl,
      capacity: Number(evtForm.capacity) || 40,
      isFeatured: evtForm.isFeatured,
      status: evtForm.status,
      whatsappOverride: evtForm.whatsappOverride.trim() || null,
      paymentQrOverride: evtForm.paymentQrOverride.trim() || null,
      paymentAccountsOverride:
        evtForm.paymentAccountsOverride.length > 0
          ? evtForm.paymentAccountsOverride
          : null,
      tiers: evtForm.tiers,
      questions: evtForm.questions,
    };

    const isUpdate = Boolean(evtForm.id);
    const res = await fetch(isUpdate ? `/api/events/${evtForm.id}` : '/api/events', {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Error guardando evento');
      return;
    }
    setEditingEvent(null);
    setSelectedEventId(data.id);
    showToast('Evento guardado.');
    await loadAll();
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settingsForm) return;
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settingsForm),
    });
    if (res.ok) {
      setShowSettings(false);
      showToast('Ajustes globales actualizados.');
      await loadAll();
    }
  }

  if (!authorized) {
    return (
      <div className="container container--narrow" style={{ maxWidth: '460px', paddingTop: '4rem' }}>
        <form onSubmit={handleLogin} className="brutalist-box brutalist-form">
          <div>
            <div className="divider" />
            <span className="label">ACCESO ORGANIZADORES</span>
            <h1 className="title-md" style={{ marginTop: '0.4rem' }}>
              PANEL DE ADMINISTRACIÓN
            </h1>
          </div>
          <div className="form-group">
            <label htmlFor="admin-pass">CLAVE DE ADMINISTRADOR</label>
            <input
              id="admin-pass"
              type="password"
              required
              autoFocus
              placeholder="Ingresa tu clave admin"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {authError && <div className="alert-box alert-box--error">{authError}</div>}
          <button type="submit" className="btn btn--red btn--full">
            [ INGRESAR AL PANEL ]
          </button>
        </form>
      </div>
    );
  }

  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

  const filteredOrders =
    orderTab === 'ALL' ? orders : orders.filter((o) => o.status === orderTab);

  const pendingCount = orders.filter((o) => o.status === 'PENDING').length;
  const approvedCount = orders.filter((o) => o.status === 'APPROVED').length;
  const cancelledCount = orders.filter((o) => o.status === 'CANCELLED').length;

  return (
    <div className="container">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div className="divider" />
          <span className="label">GESTIÓN DE BOLETERÍA</span>
          <h1 className="title-md" style={{ marginTop: '0.3rem' }}>
            PANEL ADMIN · POETAS RENACIDXS
          </h1>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <button type="button" className="btn btn--red btn--sm" onClick={() => openEventEditor('NEW')}>
            [ + NUEVO EVENTO ]
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => {
              setSettingsForm(settings);
              setShowSettings(true);
            }}
          >
            [ CUENTAS / WHATSAPP ]
          </button>
          <button type="button" className="btn btn--sm" onClick={loadAll} disabled={loading}>
            [ ↻ ACTUALIZAR ]
          </button>
          <button type="button" className="btn btn--danger-outline btn--sm" onClick={handleLogout}>
            [ SALIR ]
          </button>
        </div>
      </div>

      {toast && (
        <div className="alert-box alert-box--success" style={{ marginTop: '1rem' }}>
          {toast}
        </div>
      )}

      {/* Approved 1-click WhatsApp Banner */}
      {approvedBanner && selectedEvent && (
        <div className="brutalist-box" style={{ marginTop: '1.25rem', borderColor: 'var(--green)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
            <span className="badge badge--green">✓ BOLETA ACTIVA #{approvedBanner.code}</span>
            <button
              type="button"
              className="modal-close"
              onClick={() => setApprovedBanner(null)}
            >
              ✕
            </button>
          </div>
          <p className="prose-mono" style={{ marginTop: '0.6rem' }}>
            La boleta de <strong>{approvedBanner.buyerName}</strong> ({approvedBanner.quantity} cupo(s)) ya está confirmada.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', marginTop: '1rem' }}>
            {approvedBanner.buyerWhatsapp && (
              <a
                href={buildOrgToBuyerTicketWhatsappUrl(selectedEvent, approvedBanner, origin)}
                target="_blank"
                rel="noreferrer"
                className="btn btn--green"
              >
                [ ENVIAR BOLETA POR WHATSAPP ]
              </a>
            )}
            <Link
              href={`/boleta/${approvedBanner.qrToken}`}
              target="_blank"
              className="btn"
            >
              [ ABRIR BOLETA ]
            </Link>
          </div>
        </div>
      )}

      {/* Event Selector */}
      {events.length > 0 && selectedEvent && (
        <>
          <div className="panel-card" style={{ marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div className="form-group" style={{ minWidth: '260px', flex: 1 }}>
                <label htmlFor="evt-select">EVENTO ACTIVO EN GESTIÓN</label>
                <select
                  id="evt-select"
                  value={selectedEvent.id}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.stats.occupiedSpots}/{ev.capacity}) · {ev.status}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => openEventEditor(selectedEvent)}
                >
                  [ EDITAR EVENTO ]
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => {
                    navigator.clipboard
                      .writeText(`${origin}/e/${selectedEvent.slug}`)
                      .then(() => showToast('Link del evento copiado.'));
                  }}
                >
                  [ COPIAR LINK ]
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--solid"
                  onClick={() => setShowCourtesy(true)}
                >
                  [ + CORTESÍA ]
                </button>
                <a
                  href={`/api/events/${selectedEvent.id}/export`}
                  className="btn btn--sm"
                >
                  [ EXPORTAR CSV ]
                </a>
                <Link href="/puerta" className="btn btn--sm btn--red">
                  [ ABRIR PUERTA ]
                </Link>
              </div>
            </div>
            <div className="label" style={{ marginTop: '0.75rem' }}>
              {formatEventDate(selectedEvent.dateIso)} · {selectedEvent.venueName} · LINK: /e/{selectedEvent.slug}
            </div>
          </div>

          {/* Metrics */}
          <div className="stats-grid">
            <div className="stat-card">
              <span className="label">INVENTARIO REAL (AFORO)</span>
              <div className="stat-card__value">
                {selectedEvent.stats.occupiedSpots} / {selectedEvent.capacity}
              </div>
              <span className="label" style={{ fontSize: '0.6rem' }}>
                LIBRES: {selectedEvent.stats.availableSpots} · APROBADOS: {selectedEvent.stats.approvedSpots}
              </span>
            </div>
            <div className="stat-card">
              <span className="label">PENDIENTES</span>
              <div className="stat-card__value" style={{ color: 'var(--amber)' }}>
                {selectedEvent.stats.pendingSpots} CUPOS ({pendingCount})
              </div>
            </div>
            <div className="stat-card">
              <span className="label">ADENTRO (PUERTA)</span>
              <div className="stat-card__value" style={{ color: 'var(--green)' }}>
                {selectedEvent.stats.checkedInSpots} / {selectedEvent.stats.approvedSpots}
              </div>
            </div>
            <div className="stat-card">
              <span className="label">RECAUDO TOTAL</span>
              <div className="stat-card__value">
                {formatCop(selectedEvent.stats.totalRevenueCop)}
              </div>
              <span className="label" style={{ fontSize: '0.6rem' }}>
                TRANSF: {formatCop(selectedEvent.stats.onlineRevenueCop)} · PUERTA: {formatCop(selectedEvent.stats.doorRevenueCop)}
              </span>
            </div>
          </div>

          {/* Orders Tabs */}
          <div className="tab-bar">
            <button
              type="button"
              className={`btn btn--sm ${orderTab === 'PENDING' ? 'btn--red' : ''}`}
              onClick={() => setOrderTab('PENDING')}
            >
              PENDIENTES ({pendingCount})
            </button>
            <button
              type="button"
              className={`btn btn--sm ${orderTab === 'APPROVED' ? 'btn--solid' : ''}`}
              onClick={() => setOrderTab('APPROVED')}
            >
              APROBADAS ({approvedCount})
            </button>
            <button
              type="button"
              className={`btn btn--sm ${orderTab === 'CANCELLED' ? 'btn--solid' : ''}`}
              onClick={() => setOrderTab('CANCELLED')}
            >
              CANCELADAS ({cancelledCount})
            </button>
            <button
              type="button"
              className={`btn btn--sm ${orderTab === 'ALL' ? 'btn--solid' : ''}`}
              onClick={() => setOrderTab('ALL')}
            >
              TODAS ({orders.length})
            </button>
          </div>

          {/* Orders List */}
          {filteredOrders.length === 0 ? (
            <div className="panel-card">
              <p className="prose-mono" style={{ opacity: 0.65 }}>
                No hay reservas en esta pestaña todavía.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {filteredOrders.map((o) => {
                const age = formatPendingAge(o.createdAt);
                const isStale = o.status === 'PENDING' && age.isStale;
                const answerEntries = Object.entries(o.answers || {}).filter(([, v]) => v);
                const openedWa = o.activity?.some((a) => a.eventType === 'OPENED_WHATSAPP');
                return (
                  <div
                    key={o.id}
                    className={`order-card ${isStale ? 'order-card--stale' : ''}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setDetailOrder(o)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.95rem' }}>
                          #{o.code}
                        </strong>
                        <span
                          className={
                            o.status === 'APPROVED'
                              ? 'badge badge--green'
                              : o.status === 'PENDING'
                              ? 'badge badge--amber'
                              : 'badge badge--red'
                          }
                        >
                          {o.status}
                        </span>
                        {o.status === 'PENDING' && (
                          <span className={isStale ? 'badge badge--red' : 'badge'}>
                            {age.label}
                          </span>
                        )}
                        {o.orderType !== 'ONLINE' && (
                          <span className="badge">{o.orderType}</span>
                        )}
                      </div>
                      <strong className="ticket-price">{formatCop(o.totalCop)}</strong>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div>
                        <div style={{ fontWeight: 900, fontSize: '1rem' }}>{o.buyerName}</div>
                        <div className="label" style={{ marginTop: '0.2rem' }}>
                          {o.tierName} × {o.quantity} CUPO(S)
                          {o.buyerWhatsapp ? ` · WA: ${o.buyerWhatsapp}` : ''}
                          {o.buyerEmail ? ` · ${o.buyerEmail}` : ''}
                          {o.status === 'APPROVED' ? ` · INGRESADOS: ${o.checkedInCount}/${o.quantity}` : ''}
                        </div>
                        <div className="label" style={{ marginTop: '0.15rem', opacity: 0.72 }}>
                          RESERVA: {formatExactDateTime(o.createdAt)}
                          {openedWa ? ' · ABRIÓ WHATSAPP' : ''}
                        </div>
                      </div>
                    </div>

                    {answerEntries.length > 0 && (
                      <div className="prose-mono" style={{ fontSize: '0.74rem', opacity: 0.8, borderTop: 'var(--border)', paddingTop: '0.5rem' }}>
                        {answerEntries.map(([qid, val]) => {
                          const qLabel =
                            selectedEvent.questions.find((q) => q.id === qid)?.label || qid;
                          return (
                            <div key={qid}>
                              <strong>{qLabel}:</strong> {val}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {o.notes && (
                      <div className="prose-mono" style={{ fontSize: '0.74rem', opacity: 0.7 }}>
                        Nota: {o.notes}
                      </div>
                    )}

                    <div
                      style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.35rem' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => setDetailOrder(o)}
                      >
                        [ VER FICHA ]
                      </button>
                      {o.status === 'PENDING' && (
                        <>
                          <button
                            type="button"
                            className="btn btn--green btn--sm"
                            onClick={() => handleOrderAction(o, 'APPROVE')}
                          >
                            [ ✓ APROBAR ]
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger-outline btn--sm"
                            onClick={() => handleOrderAction(o, 'CANCEL')}
                          >
                            [ ✕ CANCELAR Y LIBERAR ]
                          </button>
                        </>
                      )}
                      {o.status === 'APPROVED' && (
                        <>
                          {o.buyerWhatsapp && (
                            <a
                              href={buildOrgToBuyerTicketWhatsappUrl(selectedEvent, o, origin)}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn--green btn--sm"
                            >
                              [ ENVIAR BOLETA POR WHATSAPP ]
                            </a>
                          )}
                          <Link
                            href={`/boleta/${o.qrToken}`}
                            target="_blank"
                            className="btn btn--sm"
                          >
                            [ VER BOLETA ]
                          </Link>
                          <button
                            type="button"
                            className="btn btn--danger-outline btn--sm"
                            onClick={() => handleOrderAction(o, 'CANCEL')}
                          >
                            [ ANULAR ]
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* COURTESY MODAL */}
      {showCourtesy && selectedEvent && (
        <div className="modal-backdrop" onClick={() => setShowCourtesy(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="title-md">EMITIR CORTESÍA</h2>
              <button type="button" className="modal-close" onClick={() => setShowCourtesy(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleCourtesySubmit} className="brutalist-form">
              <div className="form-group">
                <label>NOMBRE DEL INVITADO / ARTISTA *</label>
                <input
                  required
                  value={courtesyName}
                  onChange={(e) => setCourtesyName(e.target.value)}
                  placeholder="Ej: Laura Poeta (Invitada)"
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>WHATSAPP (OPCIONAL)</label>
                  <input
                    value={courtesyWa}
                    onChange={(e) => setCourtesyWa(e.target.value)}
                    placeholder="3001234567"
                  />
                </div>
                <div className="form-group">
                  <label>CUPOS</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={courtesyQty}
                    onChange={(e) => setCourtesyQty(Number(e.target.value) || 1)}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>NOTA (OPCIONAL)</label>
                <input
                  value={courtesyNotes}
                  onChange={(e) => setCourtesyNotes(e.target.value)}
                  placeholder="Artista, prensa, staff..."
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={courtesyCountsCap}
                  onChange={(e) => setCourtesyCountsCap(e.target.checked)}
                />
                DESCONTAR DEL AFORO DE {selectedEvent.capacity} CUPOS
              </label>
              <button type="submit" className="btn btn--red btn--full">
                [ GENERAR BOLETA DE CORTESÍA ]
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SETTINGS MODAL */}
      {showSettings && settingsForm && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="title-md">CUENTAS Y WHATSAPP GLOBALES</h2>
              <button type="button" className="modal-close" onClick={() => setShowSettings(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="brutalist-form">
              <div className="form-group">
                <label>WHATSAPP PRINCIPAL (CON INDICATIVO 57)</label>
                <input
                  required
                  value={settingsForm.defaultWhatsapp}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, defaultWhatsapp: e.target.value })
                  }
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span className="label">CUENTAS / LLAVES DE PAGO</span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() =>
                      setSettingsForm({
                        ...settingsForm,
                        defaultPaymentAccounts: [
                          ...settingsForm.defaultPaymentAccounts,
                          { label: 'NEQUI / LLAVE', value: '', holder: 'Poetas Renacidxs' },
                        ],
                      })
                    }
                  >
                    [ + CUENTA ]
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {settingsForm.defaultPaymentAccounts.map((acc, idx) => (
                    <div key={idx} className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div className="form-row">
                        <input
                          placeholder="Banco / Nequi / Llave"
                          value={acc.label}
                          onChange={(e) => {
                            const next = [...settingsForm.defaultPaymentAccounts];
                            next[idx] = { ...acc, label: e.target.value };
                            setSettingsForm({ ...settingsForm, defaultPaymentAccounts: next });
                          }}
                        />
                        <input
                          placeholder="Número o llave"
                          value={acc.value}
                          onChange={(e) => {
                            const next = [...settingsForm.defaultPaymentAccounts];
                            next[idx] = { ...acc, value: e.target.value };
                            setSettingsForm({ ...settingsForm, defaultPaymentAccounts: next });
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <input
                          placeholder="Titular"
                          value={acc.holder || ''}
                          onChange={(e) => {
                            const next = [...settingsForm.defaultPaymentAccounts];
                            next[idx] = { ...acc, holder: e.target.value };
                            setSettingsForm({ ...settingsForm, defaultPaymentAccounts: next });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn--danger-outline btn--sm"
                          onClick={() => {
                            setSettingsForm({
                              ...settingsForm,
                              defaultPaymentAccounts: settingsForm.defaultPaymentAccounts.filter(
                                (_, i) => i !== idx
                              ),
                            });
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label>IMAGEN QR DE PAGO (URL O SUBIR IMAGEN)</label>
                <input
                  placeholder="https://... (o sube abajo)"
                  value={settingsForm.defaultPaymentQrUrl}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, defaultPaymentQrUrl: e.target.value })
                  }
                />
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const dataUrl = await fileToCompressedDataUrl(file, 600);
                    setSettingsForm({ ...settingsForm, defaultPaymentQrUrl: dataUrl });
                  }}
                />
              </div>

              <button type="submit" className="btn btn--red btn--full">
                [ GUARDAR AJUSTES ]
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EVENT EDITOR MODAL */}
      {editingEvent && (
        <div className="modal-backdrop" onClick={() => setEditingEvent(null)}>
          <div className="modal-content" style={{ width: '680px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="title-md">
                {editingEvent === 'NEW' ? 'NUEVO EVENTO' : 'EDITAR EVENTO'}
              </h2>
              <button type="button" className="modal-close" onClick={() => setEditingEvent(null)}>
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="brutalist-form">
              <div className="form-group">
                <label>TÍTULO DEL EVENTO *</label>
                <input
                  required
                  value={evtForm.title}
                  onChange={(e) => setEvtForm({ ...evtForm, title: e.target.value })}
                  placeholder="Ej: NOCHE DE POESÍA · 5 DE DICIEMBRE"
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>SLUG DEL LINK (/e/...)</label>
                  <input
                    value={evtForm.slug}
                    onChange={(e) => setEvtForm({ ...evtForm, slug: e.target.value })}
                    placeholder="ej: 5-diciembre"
                  />
                </div>
                <div className="form-group">
                  <label>SUBTÍTULO</label>
                  <input
                    value={evtForm.subtitle}
                    onChange={(e) => setEvtForm({ ...evtForm, subtitle: e.target.value })}
                    placeholder="Recital + Micrófono Abierto"
                  />
                </div>
              </div>

              <div className="form-group">
                <label>DESCRIPCIÓN</label>
                <textarea
                  rows={3}
                  value={evtForm.description}
                  onChange={(e) => setEvtForm({ ...evtForm, description: e.target.value })}
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>FECHA Y HORA *</label>
                  <input
                    type="datetime-local"
                    required
                    value={evtForm.dateLocal}
                    onChange={(e) => setEvtForm({ ...evtForm, dateLocal: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>AFORO TOTAL (CUPOS) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={evtForm.capacity}
                    onChange={(e) => setEvtForm({ ...evtForm, capacity: Number(e.target.value) || 40 })}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>LUGAR *</label>
                  <input
                    required
                    value={evtForm.venueName}
                    onChange={(e) => setEvtForm({ ...evtForm, venueName: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>DIRECCIÓN / REFERENCIA</label>
                  <input
                    value={evtForm.venueAddress}
                    onChange={(e) => setEvtForm({ ...evtForm, venueAddress: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>ESTADO</label>
                  <select
                    value={evtForm.status}
                    onChange={(e) => setEvtForm({ ...evtForm, status: e.target.value as EventStatus })}
                  >
                    <option value="PUBLISHED">PUBLICADO (VENTA ACTIVA)</option>
                    <option value="PAUSED">PAUSADO</option>
                    <option value="ENDED">FINALIZADO (OCULTO EN CARTELERA)</option>
                  </select>
                </div>
                <div className="form-group" style={{ justifyContent: 'flex-end' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: 'var(--white)' }}>
                    <input
                      type="checkbox"
                      checked={evtForm.isFeatured}
                      onChange={(e) => setEvtForm({ ...evtForm, isFeatured: e.target.checked })}
                      style={{ width: 'auto' }}
                    />
                    DESTACAR EN PORTADA
                  </label>
                </div>
              </div>

              <div className="form-group">
                <label>AFICHE / PÓSTER (URL O SUBIR IMAGEN)</label>
                <input
                  value={evtForm.posterUrl}
                  onChange={(e) => setEvtForm({ ...evtForm, posterUrl: e.target.value })}
                  placeholder="https://... o sube una imagen abajo"
                />
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const dataUrl = await fileToCompressedDataUrl(file, 900);
                    setEvtForm({ ...evtForm, posterUrl: dataUrl });
                  }}
                />
              </div>

              {/* TIERS BUILDER */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span className="label" style={{ color: 'var(--red)' }}>
                    TARIFAS / TIPOS DE ENTRADA
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() =>
                      setEvtForm({
                        ...evtForm,
                        tiers: [
                          ...evtForm.tiers,
                          {
                            id: `tier-${Date.now()}`,
                            name: 'NUEVA TARIFA',
                            description: '',
                            pricingMode: 'FIXED',
                            priceCop: 20000,
                            maxPerOrder: 6,
                            active: true,
                          },
                        ],
                      })
                    }
                  >
                    [ + TARIFA ]
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {evtForm.tiers.map((tier, idx) => (
                    <div key={tier.id} className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div className="form-row">
                        <input
                          placeholder="Nombre (ej: Preventa)"
                          value={tier.name}
                          onChange={(e) => {
                            const next = [...evtForm.tiers];
                            next[idx] = { ...tier, name: e.target.value };
                            setEvtForm({ ...evtForm, tiers: next });
                          }}
                        />
                        <select
                          value={tier.pricingMode}
                          onChange={(e) => {
                            const next = [...evtForm.tiers];
                            const mode = e.target.value as PricingMode;
                            next[idx] = {
                              ...tier,
                              pricingMode: mode,
                              priceCop: mode === 'FREE' ? 0 : tier.priceCop || 15000,
                            };
                            setEvtForm({ ...evtForm, tiers: next });
                          }}
                        >
                          <option value="FIXED">PRECIO FIJO</option>
                          <option value="VOLUNTARY">APORTE VOLUNTARIO</option>
                          <option value="FREE">ENTRADA LIBRE ($0)</option>
                        </select>
                      </div>
                      <div className="form-row">
                        <input
                          type="number"
                          min={0}
                          disabled={tier.pricingMode === 'FREE'}
                          placeholder="Precio COP"
                          value={tier.priceCop}
                          onChange={(e) => {
                            const next = [...evtForm.tiers];
                            next[idx] = { ...tier, priceCop: Number(e.target.value) || 0 };
                            setEvtForm({ ...evtForm, tiers: next });
                          }}
                        />
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <input
                            placeholder="Descripción corta"
                            value={tier.description || ''}
                            onChange={(e) => {
                              const next = [...evtForm.tiers];
                              next[idx] = { ...tier, description: e.target.value };
                              setEvtForm({ ...evtForm, tiers: next });
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn--danger-outline btn--sm"
                            onClick={() =>
                              setEvtForm({
                                ...evtForm,
                                tiers: evtForm.tiers.filter((_, i) => i !== idx),
                              })
                            }
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* CUSTOM QUESTIONS BUILDER */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span className="label" style={{ color: 'var(--red)' }}>
                    CUESTIONARIO DEL EVENTO (OPCIONAL)
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() =>
                      setEvtForm({
                        ...evtForm,
                        questions: [
                          ...evtForm.questions,
                          {
                            id: `q-${Date.now()}`,
                            label: 'Nueva pregunta',
                            type: 'text',
                            required: false,
                          },
                        ],
                      })
                    }
                  >
                    [ + PREGUNTA ]
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {evtForm.questions.map((q, idx) => (
                    <div key={q.id} className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div className="form-row">
                        <input
                          placeholder="Texto de la pregunta"
                          value={q.label}
                          onChange={(e) => {
                            const next = [...evtForm.questions];
                            next[idx] = { ...q, label: e.target.value };
                            setEvtForm({ ...evtForm, questions: next });
                          }}
                        />
                        <select
                          value={q.type}
                          onChange={(e) => {
                            const next = [...evtForm.questions];
                            next[idx] = {
                              ...q,
                              type: e.target.value as CustomQuestion['type'],
                            };
                            setEvtForm({ ...evtForm, questions: next });
                          }}
                        >
                          <option value="text">TEXTO CORTO</option>
                          <option value="boolean">SÍ / NO</option>
                          <option value="select">OPCIONES (SEPARADAS POR COMA)</option>
                        </select>
                      </div>
                      {q.type === 'select' && (
                        <input
                          placeholder="Opción 1, Opción 2, Opción 3"
                          value={(q.options || []).join(', ')}
                          onChange={(e) => {
                            const next = [...evtForm.questions];
                            next[idx] = {
                              ...q,
                              options: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            };
                            setEvtForm({ ...evtForm, questions: next });
                          }}
                        />
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontFamily: 'var(--font-mono)', fontSize: '0.68rem' }}>
                          <input
                            type="checkbox"
                            checked={q.required}
                            onChange={(e) => {
                              const next = [...evtForm.questions];
                              next[idx] = { ...q, required: e.target.checked };
                              setEvtForm({ ...evtForm, questions: next });
                            }}
                            style={{ width: 'auto' }}
                          />
                          OBLIGATORIA
                        </label>
                        <button
                          type="button"
                          className="btn btn--danger-outline btn--sm"
                          onClick={() =>
                            setEvtForm({
                              ...evtForm,
                              questions: evtForm.questions.filter((_, i) => i !== idx),
                            })
                          }
                        >
                          QUITAR
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* OVERRIDES */}
              <div className="form-row">
                <div className="form-group">
                  <label>WHATSAPP ESPECÍFICO (VACÍO = GLOBAL)</label>
                  <input
                    placeholder="Ej: 573001234567"
                    value={evtForm.whatsappOverride}
                    onChange={(e) => setEvtForm({ ...evtForm, whatsappOverride: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>QR DE PAGO ESPECÍFICO (VACÍO = GLOBAL)</label>
                  <input
                    placeholder="URL de imagen QR"
                    value={evtForm.paymentQrOverride}
                    onChange={(e) => setEvtForm({ ...evtForm, paymentQrOverride: e.target.value })}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn--red btn--full">
                [ GUARDAR EVENTO ]
              </button>
            </form>
          </div>
        </div>
      )}

      {cancellingOrder && (
        <div className="modal-backdrop" onClick={() => setCancellingOrder(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <span className="label" style={{ color: 'var(--red)' }}>
                  CONFIRMAR CANCELACIÓN
                </span>
                <h2 className="title-md" style={{ marginTop: '0.15rem' }}>
                  #{cancellingOrder.code} · {cancellingOrder.buyerName}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setCancellingOrder(null)}
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>
            <p className="prose-mono" style={{ fontSize: '0.82rem', marginBottom: '0.85rem' }}>
              Se liberarán <strong>{cancellingOrder.quantity} cupo(s)</strong> en el aforo del evento.
              Elige o escribe el motivo:
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.85rem' }}>
              {[
                'No envió comprobante',
                'Duplicada / prueba',
                'Solicitó cancelación',
                'Error en datos',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`btn btn--sm ${cancelReason === preset ? 'btn--solid' : ''}`}
                  onClick={() => setCancelReason(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <form
              className="brutalist-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleOrderAction(cancellingOrder, 'CANCEL', cancelReason);
              }}
            >
              <div className="form-group">
                <label>MOTIVO (OPCIONAL)</label>
                <input
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Ej: No respondió por WhatsApp"
                />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="submit" className="btn btn--danger-outline" style={{ flex: 1 }}>
                  [ ✕ CONFIRMAR CANCELACIÓN ]
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setCancellingOrder(null)}
                >
                  [ VOLVER ]
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedEvent && (
        <OrderDetailModal
          order={
            detailOrder
              ? orders.find((o) => o.id === detailOrder.id) || detailOrder
              : null
          }
          questions={selectedEvent.questions}
          mode="ADMIN"
          onClose={() => setDetailOrder(null)}
          onApprove={(ord) => handleOrderAction(ord, 'APPROVE')}
          onCancel={(ord) => handleOrderAction(ord, 'CANCEL')}
          buildWhatsappUrl={(ord) =>
            ord.status === 'APPROVED'
              ? buildOrgToBuyerTicketWhatsappUrl(selectedEvent, ord, origin)
              : `https://wa.me/${toWhatsappNumber(ord.buyerWhatsapp)}`
          }
        />
      )}
    </div>
  );
}
