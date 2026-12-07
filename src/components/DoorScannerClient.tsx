'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CustomQuestion, EventWithStats, OrderItem } from '@/lib/types';
import { formatCop } from '@/lib/format';
import { playErrorBuzz, playSuccessChime } from '@/lib/audio';
import OrderDetailModal from '@/components/OrderDetailModal';

interface Props {
  initialAuthorized: boolean;
}

interface DoorEventSummary {
  id: string;
  title: string;
  dateIso: string;
  venueName: string;
  capacity: number;
  tiers: EventWithStats['tiers'];
  questions?: CustomQuestion[];
  stats: {
    occupiedSpots: number;
    availableSpots: number;
    approvedSpots: number;
    checkedInSpots: number;
  };
}

export default function DoorScannerClient({ initialAuthorized }: Props) {
  const [authorized, setAuthorized] = useState(initialAuthorized);
  const [pin, setPin] = useState('');
  const [authError, setAuthError] = useState('');

  const [events, setEvents] = useState<EventWithStats[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [doorEvent, setDoorEvent] = useState<DoorEventSummary | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);

  const [tab, setTab] = useState<'SCAN' | 'LIST'>('SCAN');
  const [cameraOn, setCameraOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [search, setSearch] = useState('');

  const [scannedOrder, setScannedOrder] = useState<OrderItem | null>(null);
  const [detailOrder, setDetailOrder] = useState<OrderItem | null>(null);
  const [scanError, setScanError] = useState('');
  const [scanFeedback, setScanFeedback] = useState('');

  // Door sale modal
  const [showSale, setShowSale] = useState(false);
  const [saleName, setSaleName] = useState('');
  const [saleQty, setSaleQty] = useState(1);
  const [salePrice, setSalePrice] = useState(20000);
  const [saleMethod, setSaleMethod] = useState<'DOOR_CASH' | 'DOOR_TRANSFER'>('DOOR_CASH');

  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const lastScanRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const loadEvents = useCallback(async () => {
    const res = await fetch('/api/events?all=1', { cache: 'no-store' });
    if (res.status === 401) {
      setAuthorized(false);
      return;
    }
    const list = (await res.json()) as EventWithStats[];
    setEvents(list);
    const preferred =
      list.find((e) => e.status === 'PUBLISHED') ||
      list.find((e) => e.status === 'PAUSED') ||
      list[0];
    setSelectedEventId((prev) =>
      prev && list.some((e) => e.id === prev) ? prev : preferred?.id || ''
    );
  }, []);

  const loadAttendees = useCallback(async (eventId: string) => {
    if (!eventId) return;
    const res = await fetch(`/api/door/events/${eventId}/attendees`, { cache: 'no-store' });
    if (res.status === 401) {
      setAuthorized(false);
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setDoorEvent(data.event);
      setOrders(data.orders);
      const firstFixed = data.event.tiers?.find(
        (t: { id?: string; pricingMode: string; priceCop: number }) =>
          t.pricingMode === 'FIXED' && t.id !== 'tier-preventa'
      );
      setSalePrice(firstFixed ? firstFixed.priceCop : 16000);
    }
  }, []);

  useEffect(() => {
    if (authorized) loadEvents();
  }, [authorized, loadEvents]);

  useEffect(() => {
    if (authorized && selectedEventId) {
      loadAttendees(selectedEventId);
    }
  }, [authorized, selectedEventId, loadAttendees]);

  const handleLookup = useCallback(
    async (query: string) => {
      if (!selectedEventId || !query.trim()) return;
      setScanError('');
      setScanFeedback('');
      try {
        const res = await fetch('/api/door/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventId: selectedEventId, query }),
        });
        const data = await res.json();
        if (!res.ok) {
          setScannedOrder(null);
          setScanError(data.error || 'QR no válido.');
          playErrorBuzz();
          return;
        }
        const order = data.order as OrderItem;
        setScannedOrder(order);
        if (order.status !== 'APPROVED' || order.checkedInCount >= order.quantity) {
          playErrorBuzz();
        } else {
          playSuccessChime();
        }
      } catch {
        setScannedOrder(null);
        setScanError('Error de conexión al validar el QR. Intenta nuevamente.');
        playErrorBuzz();
      }
    },
    [selectedEventId]
  );

  // Camera lifecycle
  useEffect(() => {
    if (!cameraOn || tab !== 'SCAN' || !authorized) return;
    let cancelled = false;

    async function startCam() {
      try {
        const mod = await import('html5-qrcode');
        if (cancelled) return;
        const qr = new mod.Html5Qrcode('qr-reader-region', {
          formatsToSupport: [mod.Html5QrcodeSupportedFormats.QR_CODE],
          useBarCodeDetectorIfSupported: true,
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
          verbose: false,
        });
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (decodedText) => {
            const now = Date.now();
            if (
              lastScanRef.current.text === decodedText &&
              now - lastScanRef.current.at < 2500
            ) {
              return;
            }
            lastScanRef.current = { text: decodedText, at: now };
            handleLookup(decodedText);
          },
          () => {}
        );
      } catch {
        setScanError('No se pudo abrir la cámara (recuerda usar HTTPS en móvil o usa el ingreso manual).');
        setCameraOn(false);
      }
    }

    startCam();

    return () => {
      cancelled = true;
      const inst = scannerRef.current;
      scannerRef.current = null;
      if (inst) {
        inst
          .stop()
          .then(() => inst.clear())
          .catch(() => {});
      }
    };
  }, [cameraOn, tab, authorized, handleLookup]);

  async function handlePinLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'DOOR', secret: pin }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'PIN incorrecto.');
      return;
    }
    setPin('');
    setAuthorized(true);
  }

  async function handleCheckin(orderId: string, delta: number) {
    setScanError('');
    setScanFeedback('');
    const res = await fetch('/api/door/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, delta }),
    });
    const data = await res.json();
    if (!res.ok) {
      setScanError(data.error || 'No se pudo registrar el ingreso.');
      playErrorBuzz();
      return;
    }
    const updated = data.order as OrderItem;
    setScannedOrder((prev) => (prev && prev.id === updated.id ? updated : prev));
    setScanFeedback(
      delta > 0
        ? `✓ INGRESARON ${delta} CUPO(S) DE ${updated.buyerName} (${updated.checkedInCount}/${updated.quantity})`
        : `↺ SE DESHIZO 1 INGRESO (${updated.checkedInCount}/${updated.quantity})`
    );
    playSuccessChime();
    await loadAttendees(selectedEventId);
  }

  async function handleDoorSale(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId) return;
    const res = await fetch('/api/door/sale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: selectedEventId,
        buyerName: saleName,
        quantity: saleQty,
        unitPriceCop: salePrice,
        paymentMethod: saleMethod,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Error registrando venta');
      return;
    }
    playSuccessChime();
    setShowSale(false);
    setSaleName('');
    setSaleQty(1);
    setScanFeedback(`✓ VENTA EN PUERTA REGISTRADA (#${data.order.code} · ${data.order.quantity} CUPO(S))`);
    await loadAttendees(selectedEventId);
  }

  if (!authorized) {
    return (
      <div className="container container--narrow" style={{ maxWidth: '420px', paddingTop: '4rem' }}>
        <form onSubmit={handlePinLogin} className="brutalist-box brutalist-form">
          <div>
            <div className="divider" />
            <span className="label">STAFF DE ENTRADA</span>
            <h1 className="title-md" style={{ marginTop: '0.4rem' }}>
              ACCESO PUERTA
            </h1>
          </div>
          <div className="form-group">
            <label htmlFor="door-pin">PIN DE PUERTA</label>
            <input
              id="door-pin"
              type="password"
              inputMode="numeric"
              required
              autoFocus
              placeholder="Ej: 2026"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>
          {authError && <div className="alert-box alert-box--error">{authError}</div>}
          <button type="submit" className="btn btn--red btn--full">
            [ ENTRAR A PUERTA ]
          </button>
        </form>
      </div>
    );
  }

  const remainingForScanned = scannedOrder
    ? Math.max(0, scannedOrder.quantity - scannedOrder.checkedInCount)
    : 0;
  const scannedIsValid =
    scannedOrder && scannedOrder.status === 'APPROVED' && remainingForScanned > 0;

  const filteredAttendees = orders.filter((o) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (
      o.buyerName.toLowerCase().includes(s) ||
      o.code.toLowerCase().includes(s) ||
      o.buyerWhatsapp.includes(s)
    );
  });

  return (
    <div className="container container--narrow">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <span className="label" style={{ color: 'var(--red)' }}>
            CONTROL DE INGRESO
          </span>
          <h1 className="title-md">PUERTA / TAQUILLA</h1>
        </div>
        <button type="button" className="btn btn--red btn--sm" onClick={() => setShowSale(true)}>
          [ + VENTA EN PUERTA ]
        </button>
      </div>

      {/* Event Selector + Counters */}
      {events.length > 0 && (
        <div className="panel-card" style={{ marginTop: '1rem' }}>
          <div className="form-group">
            <label>EVENTO</label>
            <select
              value={selectedEventId}
              onChange={(e) => {
                setSelectedEventId(e.target.value);
                setScannedOrder(null);
                setScanError('');
                setScanFeedback('');
              }}
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} [{ev.status}]
                </option>
              ))}
            </select>
          </div>
          {doorEvent && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.75rem', fontFamily: 'var(--font-mono)', fontSize: '0.76rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span style={{ color: 'var(--green)' }}>
                ADENTRO: {doorEvent.stats.checkedInSpots} / {doorEvent.stats.approvedSpots}
              </span>
              <span>
                CUPOS LIBRES: {doorEvent.stats.availableSpots} DE {doorEvent.capacity}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Mode Tabs */}
      <div className="tab-bar">
        <button
          type="button"
          className={`btn btn--sm ${tab === 'SCAN' ? 'btn--red' : ''}`}
          onClick={() => setTab('SCAN')}
        >
          [ ESCÁNER QR ]
        </button>
        <button
          type="button"
          className={`btn btn--sm ${tab === 'LIST' ? 'btn--solid' : ''}`}
          onClick={() => {
            setCameraOn(false);
            setTab('LIST');
          }}
        >
          [ LISTA ({orders.length}) ]
        </button>
      </div>

      {scanFeedback && (
        <div className="alert-box alert-box--success" style={{ marginBottom: '1rem' }}>
          {scanFeedback}
        </div>
      )}
      {scanError && (
        <div className="scan-banner scan-banner--err">
          <div className="title-md" style={{ color: '#ff8a80' }}>
            ✕ ACCESO DENEGADO
          </div>
          <p className="prose-mono" style={{ marginTop: '0.4rem' }}>
            {scanError}
          </p>
        </div>
      )}

      {tab === 'SCAN' ? (
        <div>
          {/* Scanned Result Card */}
          {scannedOrder && (
            <div
              className={`scan-banner ${
                scannedIsValid ? 'scan-banner--ok' : 'scan-banner--err'
              }`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <span className="badge">#{scannedOrder.code}</span>
                <span className="label" style={{ color: 'var(--white)' }}>
                  {scannedOrder.tierName}
                </span>
              </div>
              <h2 className="title-md" style={{ marginTop: '0.6rem' }}>
                {scannedOrder.buyerName}
              </h2>

              {scannedOrder.status === 'PENDING' ? (
                <p className="prose-mono" style={{ marginTop: '0.5rem', color: '#ff8a80' }}>
                  ALERTA: ESTA RESERVA ESTÁ PENDIENTE DE PAGO. NO HA SIDO APROBADA.
                </p>
              ) : scannedOrder.status === 'CANCELLED' ? (
                <p className="prose-mono" style={{ marginTop: '0.5rem', color: '#ff8a80' }}>
                  ALERTA: RESERVA CANCELADA.
                </p>
              ) : remainingForScanned === 0 ? (
                <p className="prose-mono" style={{ marginTop: '0.5rem', color: '#ff8a80' }}>
                  YA INGRESARON TODOS LOS CUPOS ({scannedOrder.checkedInCount} / {scannedOrder.quantity}).
                </p>
              ) : (
                <div style={{ marginTop: '0.85rem' }}>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9rem', fontWeight: 700 }}>
                    DISPONIBLES: {remainingForScanned} DE {scannedOrder.quantity} CUPO(S)
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.9rem' }}>
                    <button
                      type="button"
                      className="btn btn--green"
                      onClick={() => handleCheckin(scannedOrder.id, remainingForScanned)}
                    >
                      [ ENTRAN TODOS ({remainingForScanned}) ]
                    </button>
                    {remainingForScanned > 1 &&
                      Array.from({ length: Math.min(remainingForScanned - 1, 3) }, (_, i) => i + 1).map(
                        (n) => (
                          <button
                            key={n}
                            type="button"
                            className="btn"
                            onClick={() => handleCheckin(scannedOrder.id, n)}
                          >
                            [ +{n} ]
                          </button>
                        )
                      )}
                  </div>
                </div>
              )}

              {scannedOrder.checkedInCount > 0 && (
                <div style={{ marginTop: '0.85rem' }}>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => handleCheckin(scannedOrder.id, -1)}
                  >
                    [ ↺ DESHACER 1 INGRESO ]
                  </button>
                </div>
              )}

              <div style={{ marginTop: '0.85rem' }}>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setDetailOrder(scannedOrder)}
                >
                  [ VER FICHA COMPLETA ]
                </button>
              </div>
            </div>
          )}

          {/* Camera Controls */}
          <div className="panel-card" style={{ marginBottom: '1rem' }}>
            <button
              type="button"
              className={`btn btn--full ${cameraOn ? 'btn--danger-outline' : 'btn--solid'}`}
              onClick={() => setCameraOn((v) => !v)}
            >
              {cameraOn ? '[ PAUSAR CÁMARA ]' : '[ ACTIVAR CÁMARA QR ]'}
            </button>
            <div
              id="qr-reader-region"
              style={{
                marginTop: cameraOn ? '1rem' : 0,
                width: '100%',
                overflow: 'hidden',
              }}
            />
          </div>

          {/* Manual Code Fallback */}
          <form
            className="panel-card brutalist-form"
            onSubmit={(e) => {
              e.preventDefault();
              handleLookup(manualCode);
              setManualCode('');
            }}
          >
            <div className="form-group">
              <label htmlFor="manual-code">BUSCAR POR CÓDIGO (#PR-001) O TOKEN QR</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input
                  id="manual-code"
                  placeholder="Ej: PR-001"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                />
                <button type="submit" className="btn btn--solid">
                  [ BUSCAR ]
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : (
        <div>
          <div className="form-group" style={{ marginBottom: '1rem' }}>
            <input
              placeholder="Buscar por nombre, código (#PR-001) o WhatsApp..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {filteredAttendees.map((o) => {
              const rem = Math.max(0, o.quantity - o.checkedInCount);
              return (
                <div
                  key={o.id}
                  className="order-card"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setDetailOrder(o)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div>
                      <strong>{o.buyerName}</strong>{' '}
                      <span className="label">#{o.code}</span>
                      <div className="label" style={{ marginTop: '0.15rem' }}>
                        {o.tierName} · INGRESADOS: {o.checkedInCount}/{o.quantity}
                      </div>
                    </div>
                    <span
                      className={
                        o.status === 'PENDING'
                          ? 'badge badge--amber'
                          : rem === 0
                          ? 'badge badge--green'
                          : 'badge'
                      }
                    >
                      {o.status === 'PENDING'
                        ? 'SIN PAGAR'
                        : rem === 0
                        ? 'ADENTRO'
                        : `FALTAN ${rem}`}
                    </span>
                  </div>

                  {o.status === 'APPROVED' && (
                    <div
                      style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => setDetailOrder(o)}
                      >
                        [ VER FICHA ]
                      </button>
                      {rem > 0 && (
                        <>
                          <button
                            type="button"
                            className="btn btn--green btn--sm"
                            onClick={() => handleCheckin(o.id, rem)}
                          >
                            [ ENTRAN {rem === o.quantity ? 'TODOS' : rem} ]
                          </button>
                          {rem > 1 && (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => handleCheckin(o.id, 1)}
                            >
                              [ +1 ]
                            </button>
                          )}
                        </>
                      )}
                      {o.checkedInCount > 0 && (
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => handleCheckin(o.id, -1)}
                        >
                          [ -1 ]
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DOOR SALE MODAL */}
      {showSale && (
        <div className="modal-backdrop" onClick={() => setShowSale(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="title-md">VENTA EN TAQUILLA</h2>
              <button type="button" className="modal-close" onClick={() => setShowSale(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleDoorSale} className="brutalist-form">
              <div className="form-group">
                <label>NOMBRE (OPCIONAL)</label>
                <input
                  value={saleName}
                  onChange={(e) => setSaleName(e.target.value)}
                  placeholder="Ej: Visitante puerta"
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>CANTIDAD</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={saleQty}
                    onChange={(e) => setSaleQty(Number(e.target.value) || 1)}
                  />
                </div>
                <div className="form-group">
                  <label>VALOR UNITARIO (COP)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={salePrice}
                    onChange={(e) => setSalePrice(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>MEDIO DE PAGO</label>
                <select
                  value={saleMethod}
                  onChange={(e) => setSaleMethod(e.target.value as 'DOOR_CASH' | 'DOOR_TRANSFER')}
                >
                  <option value="DOOR_CASH">EFECTIVO</option>
                  <option value="DOOR_TRANSFER">TRANSFERENCIA / NEQUI EN PUERTA</option>
                </select>
              </div>
              <div className="label">
                TOTAL A COBRAR: <strong style={{ color: 'var(--white)' }}>{formatCop(saleQty * salePrice)}</strong>
              </div>
              <button type="submit" className="btn btn--red btn--full">
                [ REGISTRAR VENTA E INGRESO ]
              </button>
            </form>
          </div>
        </div>
      )}

      <OrderDetailModal
        order={
          detailOrder
            ? orders.find((o) => o.id === detailOrder.id) || detailOrder
            : null
        }
        questions={doorEvent?.questions || []}
        mode="DOOR"
        onClose={() => setDetailOrder(null)}
        onCheckin={handleCheckin}
      />
    </div>
  );
}
