'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { TicketPublicView } from '@/lib/types';
import {
  buildBuyerToOrgWhatsappUrl,
  formatCop,
  formatEventDate,
} from '@/lib/format';
import { downloadBrutalistTicketPng } from '@/lib/ticketCanvas';
import { trackOrderActivity } from '@/lib/activityClient';

interface Props {
  initialData: TicketPublicView;
}

export default function TicketCardClient({ initialData }: Props) {
  const [data, setData] = useState<TicketPublicView>(initialData);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);

  const { order, event } = data;

  useEffect(() => {
    trackOrderActivity(order.qrToken, 'VIEWED_TICKET', order.status);
  }, [order.qrToken]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (order.status !== 'APPROVED') return;
    QRCode.toDataURL(order.qrToken, {
      width: 280,
      margin: 2,
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [order.qrToken, order.status]);

  async function refreshStatus() {
    try {
      const res = await fetch(`/api/tickets/${order.qrToken}`, { cache: 'no-store' });
      if (res.ok) {
        setData(await res.json());
      }
    } catch {
      // ignore
    }
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadBrutalistTicketPng(event, order);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="digital-ticket">
      <div className="digital-ticket__top">
        <span>POETAS RENACIDXS</span>
        <span>#{order.code}</span>
      </div>

      <div className="digital-ticket__section">
        <div style={{ marginBottom: '0.85rem' }}>
          {order.status === 'APPROVED' && (
            <span className="badge badge--green">● BOLETA CONFIRMADA</span>
          )}
          {order.status === 'PENDING' && (
            <span className="badge badge--amber">● PENDIENTE DE VALIDACIÓN</span>
          )}
          {order.status === 'CANCELLED' && (
            <span className="badge badge--red">● RESERVA CANCELADA</span>
          )}
        </div>

        <h1 className="title-md">{event.title}</h1>
        <div className="divider" style={{ marginTop: '0.85rem' }} />

        <div className="ticket-meta" style={{ marginTop: '0.75rem' }}>
          <p>
            <span>ASISTENTE</span>
            <span>{order.buyerName}</span>
          </p>
          <p>
            <span>TARIFA</span>
            <span>{order.tierName}</span>
          </p>
          <p>
            <span>CUPOS EN ESTE QR</span>
            <span>
              {order.quantity === 1 ? '1 ENTRADA' : `${order.quantity} ENTRADAS (GRUPAL)`}
            </span>
          </p>
          <p>
            <span>FECHA</span>
            <span>{formatEventDate(event.dateIso)}</span>
          </p>
          <p>
            <span>LUGAR</span>
            <span>{event.venueName}</span>
          </p>
          <p>
            <span>VALOR</span>
            <span>{order.totalCop === 0 ? 'LIBRE / CORTESÍA' : formatCop(order.totalCop)}</span>
          </p>
          {order.status === 'APPROVED' && (
            <p>
              <span>INGRESADOS</span>
              <span>
                {order.checkedInCount} / {order.quantity}
              </span>
            </p>
          )}
        </div>
      </div>

      <div className="digital-ticket__section digital-ticket__perf">
        {order.status === 'APPROVED' ? (
          <div style={{ textAlign: 'center' }}>
            <div className="digital-ticket__qr-wrap">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={`QR Boleta #${order.code}`} width={220} height={220} />
              ) : (
                <div style={{ width: 220, height: 220, display: 'grid', placeItems: 'center', color: '#000' }}>
                  GENERANDO QR...
                </div>
              )}
              <span
                style={{
                  color: '#000',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                }}
              >
                #{order.code} · {order.quantity} CUPO(S)
              </span>
            </div>

            <p className="prose-mono" style={{ fontSize: '0.75rem', marginTop: '1rem', opacity: 0.75 }}>
              Guarda tu boleta como imagen para llevarla sin depender de señal en la entrada
              {order.quantity > 1 ? ' o compártela con tus acompañantes' : ''}.
            </p>

            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="btn btn--red btn--full"
              style={{ marginTop: '1rem' }}
            >
              {downloading ? '[ GENERANDO IMAGEN... ]' : '[ DESCARGAR BOLETA (PNG) ]'}
            </button>
          </div>
        ) : order.status === 'PENDING' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <p className="prose-mono" style={{ fontSize: '0.82rem' }}>
              Tu reserva está apartada. Apenas confirmemos tu comprobante en WhatsApp, este mismo
              enlace activará tu código QR oficial.
            </p>
            <a
              href={buildBuyerToOrgWhatsappUrl(event, order)}
              target="_blank"
              rel="noreferrer"
              className="btn btn--red btn--full"
              onClick={() => trackOrderActivity(order.qrToken, 'OPENED_WHATSAPP')}
            >
              [ ENVIAR COMPROBANTE POR WHATSAPP ]
            </a>
            <button type="button" onClick={refreshStatus} className="btn btn--full">
              [ ACTUALIZAR ESTADO ]
            </button>
          </div>
        ) : (
          <p className="prose-mono" style={{ color: '#ffb3b3', fontSize: '0.82rem' }}>
            Esta reserva fue cancelada y los cupos fueron liberados. Si crees que es un error,
            escríbenos por WhatsApp.
          </p>
        )}
      </div>
    </div>
  );
}
