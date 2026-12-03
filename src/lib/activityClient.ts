import type { OrderActivityType } from './types';

export function trackOrderActivity(
  qrToken: string,
  eventType: OrderActivityType,
  detail = ''
): void {
  if (!qrToken) return;
  try {
    void fetch(`/api/tickets/${encodeURIComponent(qrToken)}/activity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType, detail }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore tracking failures
  }
}
