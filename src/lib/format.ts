import type { EventWithStats, OrderItem } from './types';

export function formatCop(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return '$' + safe.toLocaleString('es-CO');
}

export function formatEventDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return iso;
  }
}

export function formatExactDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return iso;
  }
}

export function normalizeColombianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('57')) {
    return digits.slice(2);
  }
  return digits;
}

export function toWhatsappNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `57${digits}`;
  return digits;
}

export function summarizeUserAgent(ua: string | null): string {
  if (!ua) return '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
    ? 'Android'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua)
    ? 'Mac'
    : /Linux/i.test(ua)
    ? 'Linux'
    : '';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
    ? 'Chrome'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
    ? 'Safari'
    : '';
  const kind = isMobile ? 'Móvil' : 'Computador';
  const parts = [os, browser].filter(Boolean).join(' · ');
  return parts ? `${kind} (${parts})` : kind;
}

export function formatPendingAge(createdAtIso: string): { label: string; isStale: boolean } {
  const diffMs = Math.max(0, Date.now() - new Date(createdAtIso).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return { label: 'HACE UN MOMENTO', isStale: false };
  if (mins < 60) return { label: `HACE ${mins} MIN`, isStale: false };
  const hours = Math.floor(mins / 60);
  if (hours < 24) return { label: `HACE ${hours}H`, isStale: hours >= 12 };
  const days = Math.floor(hours / 24);
  return { label: `HACE ${days}D`, isStale: true };
}

export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function buildBuyerToOrgWhatsappUrl(
  event: EventWithStats,
  order: OrderItem
): string {
  const wa = toWhatsappNumber(event.effectiveWhatsapp);
  const lines = [
    `Hola Poetas Renacidxs`,
    ``,
    `Hice la reserva *#${order.code}* para *${event.title}*:`,
    `• Nombre: ${order.buyerName}`,
    `• Entrada: ${order.tierName} x${order.quantity}`,
    `• Total a transferir: *${formatCop(order.totalCop)}*`,
    ``,
    `Adjunto el comprobante de pago:`,
  ];
  return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export interface PublicCapacityDisplay {
  capacity: number;
  occupied: number;
  available: number;
  fillPercent: number;
  isSoldOut: boolean;
}

/**
 * Ajusta el marcador público de aforo para eventos de 40 cupos:
 * parte de 10 cupos ya cubiertos (muestra 30 disponibles de 40) y descuenta
 * 1 a 1 por cada boleta real comprada (si una compra es de 2 boletas, descuenta 2).
 * El inventario real (0..40) se conserva intacto en /admin y /puerta.
 */
export function getPublicCapacityDisplay(
  occupiedSpots: number,
  realCapacity: number
): PublicCapacityDisplay {
  const safeCap = Math.max(1, Math.floor(realCapacity));
  const safeOcc = Math.max(0, Math.floor(occupiedSpots));
  const realAvailable = Math.max(0, safeCap - safeOcc);

  if (safeCap === 40) {
    const publicCap = 40;
    const baseOcc = 10; // 10 boletas cubiertas -> arranca mostrando 30 disponibles de 40
    if (realAvailable <= 0) {
      return {
        capacity: publicCap,
        occupied: publicCap,
        available: 0,
        fillPercent: 100,
        isSoldOut: true,
      };
    }
    const occupied = Math.min(publicCap - 1, baseOcc + safeOcc);
    const available = publicCap - occupied;
    return {
      capacity: publicCap,
      occupied,
      available,
      fillPercent: Math.round((occupied / publicCap) * 100),
      isSoldOut: false,
    };
  }

  const occupied = Math.min(safeCap, safeOcc);
  return {
    capacity: safeCap,
    occupied,
    available: realAvailable,
    fillPercent: Math.min(100, Math.round((occupied / safeCap) * 100)),
    isSoldOut: realAvailable <= 0,
  };
}

export function buildOrgToBuyerTicketWhatsappUrl(
  event: EventWithStats,
  order: OrderItem,
  siteOrigin: string
): string {
  const wa = toWhatsappNumber(order.buyerWhatsapp);
  const ticketUrl = `${siteOrigin.replace(/\/$/, '')}/boleta/${order.qrToken}`;
  const cuposLabel =
    order.quantity === 1 ? '1 entrada' : `${order.quantity} entradas (1 solo QR grupal)`;
  const lines = [
    `¡Hola ${order.buyerName}! Tu pago fue confirmado`,
    ``,
    `Evento: *${event.title}*`,
    `Fecha: ${formatEventDate(event.dateIso)}`,
    `Lugar: ${event.venueName}`,
    `Reserva: *#${order.code}* — ${cuposLabel}`,
    ``,
    `Abre tu boleta con QR aquí (puedes descargarla como imagen para llevarla sin internet):`,
    ticketUrl,
  ];
  return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
}
