import QRCode from 'qrcode';
import type { EventWithStats, OrderItem } from './types';
import { formatCop, formatEventDate } from './format';

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.toUpperCase().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function downloadBrutalistTicketPng(
  event: EventWithStats,
  order: OrderItem
): Promise<void> {
  const W = 1080;
  const H = 1600;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Deep burgundy background
  ctx.fillStyle = '#1b0406';
  ctx.fillRect(0, 0, W, H);

  // Crimson offset shadow frame
  ctx.fillStyle = '#7e1119';
  ctx.fillRect(72, 72, W - 120, H - 120);

  // Main burgundy ticket card with double gold border
  const cardX = 48;
  const cardY = 48;
  const cardW = W - 120;
  const cardH = H - 120;
  ctx.fillStyle = '#240508';
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = '#e5a812';
  ctx.lineWidth = 6;
  ctx.strokeRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = 'rgba(229, 168, 18, 0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(cardX + 14, cardY + 14, cardW - 28, cardH - 28);

  // Wine-red top header bar with gold text
  ctx.fillStyle = '#540b11';
  ctx.fillRect(cardX, cardY, cardW, 92);
  ctx.fillStyle = '#e5a812';
  ctx.fillRect(cardX, cardY + 92, cardW, 4);
  ctx.fillStyle = '#f5c954';
  ctx.font = 'bold 30px "Space Mono", monospace';
  ctx.fillText('✦ POETAS RENACIDXS · BOLETA OFICIAL', cardX + 42, cardY + 58);

  // Order code on right
  ctx.textAlign = 'right';
  ctx.fillText(`#${order.code}`, cardX + cardW - 42, cardY + 58);
  ctx.textAlign = 'left';

  // Event title
  let y = cardY + 180;
  ctx.fillStyle = '#e5a812';
  ctx.font = '900 64px "Space Grotesk", Arial, sans-serif';
  const titleLines = wrapLines(ctx, event.title, cardW - 84).slice(0, 3);
  for (const line of titleLines) {
    ctx.fillText(line, cardX + 42, y);
    y += 74;
  }

  // Gold editorial divider
  ctx.fillStyle = '#e5a812';
  ctx.fillRect(cardX + 42, y - 24, 110, 6);
  y += 30;

  // Metadata rows
  const rows: Array<[string, string]> = [
    ['ASISTENTE', order.buyerName.toUpperCase()],
    ['ENTRADA', `${order.tierName.toUpperCase()} · ${order.quantity === 1 ? '1 CUPO' : `${order.quantity} CUPOS (QR GRUPAL)`}`],
    ['FECHA', formatEventDate(event.dateIso).toUpperCase()],
    ['LUGAR', event.venueName.toUpperCase()],
    ['VALOR', order.totalCop === 0 ? 'ENTRADA LIBRE / CORTESÍA' : formatCop(order.totalCop)],
  ];

  for (const [k, v] of rows) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '24px "Space Mono", monospace';
    ctx.fillText(k, cardX + 42, y);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px "Space Grotesk", Arial, sans-serif';
    const valLines = wrapLines(ctx, v, cardW - 84).slice(0, 2);
    y += 38;
    for (const vl of valLines) {
      ctx.fillText(vl, cardX + 42, y);
      y += 36;
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cardX + 42, y - 10);
    ctx.lineTo(cardX + cardW - 42, y - 10);
    ctx.stroke();
    y += 28;
  }

  // Perforated dashed divider
  const perfY = cardY + cardH - 560;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 14]);
  ctx.beginPath();
  ctx.moveTo(cardX, perfY);
  ctx.lineTo(cardX + cardW, perfY);
  ctx.stroke();
  ctx.restore();

  // QR Box
  const qrSize = 370;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, order.qrToken, {
    width: qrSize,
    margin: 2,
    color: { dark: '#000000', light: '#ffffff' },
  });

  const qrBoxPad = 24;
  const qrBoxSize = qrSize + qrBoxPad * 2;
  const qrBoxX = cardX + (cardW - qrBoxSize) / 2;
  const qrBoxY = perfY + 42;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
  ctx.drawImage(qrCanvas, qrBoxX + qrBoxPad, qrBoxY + qrBoxPad, qrSize, qrSize);

  // Bottom caption
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 24px "Space Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(
    `PRESENTA ESTE QR EN LA ENTRADA · #${order.code}`,
    cardX + cardW / 2,
    qrBoxY + qrBoxSize + 52
  );

  // Trigger download
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `BOLETA-${order.code}-POETAS-RENACIDXS.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
