'use client';

import type { CustomQuestion, OrderItem } from '@/lib/types';
import {
  formatCop,
  formatExactDateTime,
  formatPendingAge,
  toWhatsappNumber,
} from '@/lib/format';

interface Props {
  order: OrderItem | null;
  questions?: CustomQuestion[];
  mode: 'ADMIN' | 'DOOR';
  onClose: () => void;
  onApprove?: (order: OrderItem) => void;
  onCancel?: (order: OrderItem) => void;
  buildWhatsappUrl?: (order: OrderItem) => string;
  onCheckin?: (orderId: string, delta: number) => void;
}

function orderTypeLabel(type: OrderItem['orderType']): string {
  switch (type) {
    case 'ONLINE':
      return 'EN LÍNEA';
    case 'COURTESY':
      return 'CORTESÍA';
    case 'DOOR_CASH':
      return 'TAQUILLA (EFECTIVO)';
    case 'DOOR_TRANSFER':
      return 'TAQUILLA (TRANSF.)';
    default:
      return type;
  }
}

export default function OrderDetailModal({
  order,
  questions = [],
  mode,
  onClose,
  onApprove,
  onCancel,
  buildWhatsappUrl,
  onCheckin,
}: Props) {
  if (!order) return null;

  const age = formatPendingAge(order.createdAt);
  const answerEntries = Object.entries(order.answers || {}).filter(([, v]) => v);
  const activity = order.activity || [];
  const remaining = Math.max(0, order.quantity - order.checkedInCount);
  const waHref = buildWhatsappUrl
    ? buildWhatsappUrl(order)
    : order.buyerWhatsapp
    ? `https://wa.me/${toWhatsappNumber(order.buyerWhatsapp)}`
    : '';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '640px', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="modal-header">
          <div>
            <span className="label" style={{ color: 'var(--red)' }}>
              FICHA DE BOLETA
            </span>
            <h2 className="title-md" style={{ marginTop: '0.15rem' }}>
              #{order.code} · {order.buyerName}
            </h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar ficha">
            ✕
          </button>
        </div>

        {/* Status Badges */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <span
            className={
              order.status === 'APPROVED'
                ? 'badge badge--green'
                : order.status === 'PENDING'
                ? 'badge badge--amber'
                : 'badge badge--red'
            }
          >
            {order.status}
          </span>
          <span className="badge">{orderTypeLabel(order.orderType)}</span>
          {order.status === 'PENDING' && (
            <span className={age.isStale ? 'badge badge--red' : 'badge'}>
              {age.label}
            </span>
          )}
          {!order.countsTowardCapacity && (
            <span className="badge">NO OCUPA AFORO</span>
          )}
        </div>

        {/* Buyer Data */}
        <div className="panel-card" style={{ marginBottom: '0.85rem' }}>
          <div className="label" style={{ color: 'var(--red)', marginBottom: '0.5rem' }}>
            DATOS DEL ASISTENTE
          </div>
          <div className="prose-mono" style={{ fontSize: '0.8rem', display: 'grid', gap: '0.3rem' }}>
            <div>
              <strong>Nombre:</strong> {order.buyerName}
            </div>
            <div>
              <strong>WhatsApp:</strong> {order.buyerWhatsapp || 'No registrado'}
            </div>
            <div>
              <strong>Correo:</strong> {order.buyerEmail || 'No registrado'}
            </div>
          </div>
        </div>

        {/* Ticket & Payment Data */}
        <div className="panel-card" style={{ marginBottom: '0.85rem' }}>
          <div className="label" style={{ color: 'var(--red)', marginBottom: '0.5rem' }}>
            DETALLES Y FECHAS
          </div>
          <div className="prose-mono" style={{ fontSize: '0.8rem', display: 'grid', gap: '0.3rem' }}>
            <div>
              <strong>Tarifa:</strong> {order.tierName}
            </div>
            <div>
              <strong>Cupos:</strong> {order.quantity} · <strong>Ingresados:</strong>{' '}
              {order.checkedInCount}/{order.quantity}
            </div>
            <div>
              <strong>Valor total:</strong>{' '}
              {order.totalCop === 0 ? 'LIBRE / CORTESÍA' : formatCop(order.totalCop)}
            </div>
            <div>
              <strong>Reserva creada:</strong> {formatExactDateTime(order.createdAt)}
            </div>
            {order.approvedAt && (
              <div>
                <strong>Aprobada:</strong> {formatExactDateTime(order.approvedAt)}
              </div>
            )}
            {order.cancelledAt && (
              <div>
                <strong>Cancelada:</strong> {formatExactDateTime(order.cancelledAt)}
              </div>
            )}
            {order.notes && (
              <div>
                <strong>Notas:</strong> {order.notes}
              </div>
            )}
          </div>
        </div>

        {/* Questionnaire Answers */}
        {answerEntries.length > 0 && (
          <div className="panel-card" style={{ marginBottom: '0.85rem' }}>
            <div className="label" style={{ color: 'var(--red)', marginBottom: '0.5rem' }}>
              RESPUESTAS DEL FORMULARIO
            </div>
            <div className="prose-mono" style={{ fontSize: '0.8rem', display: 'grid', gap: '0.3rem' }}>
              {answerEntries.map(([qid, val]) => {
                const qLabel = questions.find((q) => q.id === qid)?.label || qid;
                return (
                  <div key={qid}>
                    <strong>{qLabel}:</strong> {val}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Activity Timeline */}
        <div className="panel-card" style={{ marginBottom: '1rem' }}>
          <div className="label" style={{ color: 'var(--red)', marginBottom: '0.5rem' }}>
            HISTORIAL DE ACTIVIDAD EN LA PLATAFORMA
          </div>
          {activity.length === 0 ? (
            <div className="prose-mono" style={{ fontSize: '0.76rem', opacity: 0.75 }}>
              Reserva registrada el {formatExactDateTime(order.createdAt)}. Sin eventos adicionales
              registrados (orden creada antes de activar el historial).
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {activity.map((act) => (
                <div
                  key={act.id}
                  className="prose-mono"
                  style={{
                    fontSize: '0.76rem',
                    borderLeft: '2px solid var(--red)',
                    paddingLeft: '0.6rem',
                  }}
                >
                  <div style={{ fontWeight: 700 }}>{act.label}</div>
                  <div style={{ opacity: 0.72, fontSize: '0.7rem' }}>
                    {formatExactDateTime(act.createdAt)}
                    {act.detail ? ` · ${act.detail}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Contextual Actions */}
        {mode === 'ADMIN' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {order.status === 'PENDING' && onApprove && (
              <button
                type="button"
                className="btn btn--green btn--sm"
                onClick={() => {
                  onApprove(order);
                  onClose();
                }}
              >
                [ ✓ APROBAR PAGO ]
              </button>
            )}
            {order.status === 'CANCELLED' && onApprove && (
              <button
                type="button"
                className="btn btn--green btn--sm"
                onClick={() => {
                  onApprove(order);
                  onClose();
                }}
              >
                [ ↺ RE-APROBAR ]
              </button>
            )}
            {order.status !== 'CANCELLED' && onCancel && (
              <button
                type="button"
                className="btn btn--danger-outline btn--sm"
                onClick={() => {
                  onCancel(order);
                  onClose();
                }}
              >
                [ ✕ CANCELAR ]
              </button>
            )}
            {waHref && (
              <a href={waHref} target="_blank" rel="noreferrer" className="btn btn--sm">
                [ WHATSAPP ]
              </a>
            )}
            <a
              href={`/boleta/${order.qrToken}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn--sm"
            >
              [ VER BOLETA ]
            </a>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {order.status === 'PENDING' && (
              <div className="prose-mono" style={{ color: '#f5b041', fontSize: '0.78rem' }}>
                ORDEN PENDIENTE DE PAGO — Debe aprobarse en Admin antes de registrar ingreso.
              </div>
            )}
            {order.status === 'APPROVED' && onCheckin && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {remaining > 0 && (
                  <>
                    <button
                      type="button"
                      className="btn btn--green btn--sm"
                      onClick={() => onCheckin(order.id, remaining)}
                    >
                      [ ENTRAN {remaining === order.quantity ? 'TODOS' : remaining} ]
                    </button>
                    {remaining > 1 && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => onCheckin(order.id, 1)}
                      >
                        [ +1 ]
                      </button>
                    )}
                  </>
                )}
                {order.checkedInCount > 0 && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => onCheckin(order.id, -1)}
                  >
                    [ -1 ]
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
