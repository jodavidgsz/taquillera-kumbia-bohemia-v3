import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 3457;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-boleteria-test-'));
const DB_PATH = path.join(TMP_DIR, 'test.sqlite');

let serverProc = null;

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/events`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('Server did not become ready in time');
}

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  return setCookie ? setCookie.split(';')[0] : '';
}

test.before(async () => {
  const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
  serverProc = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
    env: {
      ...process.env,
      SQLITE_DB_PATH: DB_PATH,
      DATABASE_URL: '',
      ADMIN_PASSWORD: 'test-admin-secret',
      DOOR_PIN: '9999',
      SESSION_SECRET: 'test-hmac-secret',
    },
    stdio: 'pipe',
  });
  await waitForServer(BASE_URL);
});

test.after(async () => {
  if (serverProc) {
    serverProc.kill();
    await new Promise((r) => setTimeout(r, 400));
  }
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('End-to-end ticketing flow: capacity, WhatsApp pending/approve, partial group QR, door PIN isolation & CSV', async () => {
  // 1. Seeded Dec 5 event is live with 40 spots
  const eventsRes = await fetch(`${BASE_URL}/api/events`);
  assert.equal(eventsRes.status, 200);
  const events = await eventsRes.json();
  assert.equal(events.length, 1);
  const evt = events[0];
  assert.equal(evt.slug, '5-diciembre');
  assert.equal(evt.capacity, 40);
  assert.equal(evt.stats.availableSpots, 40);
  assert.equal(evt.stats.totalRevenueCop, undefined);
  assert.equal(evt.stats.onlineRevenueCop, undefined);

  // 2. Reserve 4 group tickets -> PENDING, spots drop 40 -> 36
  const order1Res = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId: evt.id,
      tierId: 'tier-preventa',
      quantity: 4,
      buyerName: 'María Gómez',
      buyerWhatsapp: '3001234567',
      answers: { 'q-mic': 'Sí', 'q-canal': 'Instagram' },
    }),
  });
  assert.equal(order1Res.status, 201);
  const order1Data = await order1Res.json();
  assert.equal(order1Data.order.status, 'PENDING');
  assert.equal(order1Data.order.totalCop, 40000);
  assert.equal(order1Data.event.stats.availableSpots, 36);

  // 3. Door PIN cannot access admin endpoints
  const doorLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'DOOR', secret: '9999' }),
  });
  assert.equal(doorLogin.status, 200);
  const doorCookie = extractCookie(doorLogin);

  const forbiddenSettings = await fetch(`${BASE_URL}/api/settings`, {
    headers: { Cookie: doorCookie },
  });
  assert.equal(forbiddenSettings.status, 401);

  // 4. Door check-in on PENDING order must be rejected (403)
  const pendingCheckin = await fetch(`${BASE_URL}/api/door/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ orderId: order1Data.order.id, delta: 1 }),
  });
  assert.equal(pendingCheckin.status, 403);

  // 5. Admin login & approve order #1
  const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'ADMIN', secret: 'test-admin-secret' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = extractCookie(adminLogin);

  const approveRes = await fetch(`${BASE_URL}/api/orders/${order1Data.order.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ action: 'APPROVE' }),
  });
  assert.equal(approveRes.status, 200);
  const approvedOrder = await approveRes.json();
  assert.equal(approvedOrder.status, 'APPROVED');

  // 6. Partial group check-in via Door: +2, +2, then 5th blocked (409), then -1 undo
  const scanRes = await fetch(`${BASE_URL}/api/door/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ eventId: evt.id, query: approvedOrder.qrToken }),
  });
  assert.equal(scanRes.status, 200);

  const in2 = await fetch(`${BASE_URL}/api/door/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ orderId: approvedOrder.id, delta: 2 }),
  });
  assert.equal(in2.status, 200);
  assert.equal((await in2.json()).order.checkedInCount, 2);

  const in2More = await fetch(`${BASE_URL}/api/door/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ orderId: approvedOrder.id, delta: 2 }),
  });
  assert.equal(in2More.status, 200);
  assert.equal((await in2More.json()).order.checkedInCount, 4);

  const overCheck = await fetch(`${BASE_URL}/api/door/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ orderId: approvedOrder.id, delta: 1 }),
  });
  assert.equal(overCheck.status, 409);

  const undo1 = await fetch(`${BASE_URL}/api/door/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ orderId: approvedOrder.id, delta: -1 }),
  });
  assert.equal(undo1.status, 200);
  assert.equal((await undo1.json()).order.checkedInCount, 3);

  // 7. Cancel a pending order releases capacity immediately
  const order2Res = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId: evt.id,
      tierId: 'tier-preventa',
      quantity: 3,
      buyerName: 'Carlos Pérez',
      buyerWhatsapp: '3119876543',
      answers: { 'q-mic': 'No' },
    }),
  });
  assert.equal(order2Res.status, 201);
  const order2 = (await order2Res.json()).order;

  const cancelRes = await fetch(`${BASE_URL}/api/orders/${order2.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ action: 'CANCEL' }),
  });
  assert.equal(cancelRes.status, 200);

  const evtAfterCancel = await (await fetch(`${BASE_URL}/api/events/${evt.id}`)).json();
  assert.equal(evtAfterCancel.stats.availableSpots, 36);

  // 8. Courtesy outside capacity does not reduce availableSpots; door sale does
  const courtesyRes = await fetch(`${BASE_URL}/api/orders/courtesy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      eventId: evt.id,
      buyerName: 'Poeta Invitada',
      quantity: 2,
      countsTowardCapacity: false,
      notes: 'Artista',
    }),
  });
  assert.equal(courtesyRes.status, 201);

  const doorSaleRes = await fetch(`${BASE_URL}/api/door/sale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({
      eventId: evt.id,
      buyerName: 'Taquilla Efectivo',
      quantity: 2,
      unitPriceCop: 20000,
      paymentMethod: 'DOOR_CASH',
    }),
  });
  assert.equal(doorSaleRes.status, 201);

  const evtPublicFinal = await (await fetch(`${BASE_URL}/api/events/${evt.id}`)).json();
  assert.equal(evtPublicFinal.stats.totalRevenueCop, undefined);

  const evtFinal = await (
    await fetch(`${BASE_URL}/api/events/${evt.id}`, {
      headers: { Cookie: adminCookie },
    })
  ).json();
  assert.equal(evtFinal.stats.availableSpots, 34); // 40 - 4 (María) - 2 (Taquilla); courtesy excluded
  assert.equal(evtFinal.stats.onlineRevenueCop, 40000);
  assert.equal(evtFinal.stats.doorRevenueCop, 40000);

  // 9. Create a FREE event and verify auto-approval + atomic capacity limit
  const freeEvtRes = await fetch(`${BASE_URL}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      title: 'Taller Libre',
      slug: 'taller-libre',
      dateIso: '2026-12-10T18:00:00-05:00',
      venueName: 'Parque',
      capacity: 2,
      tiers: [
        {
          id: 'free-1',
          name: 'ENTRADA LIBRE',
          pricingMode: 'FREE',
          priceCop: 0,
          maxPerOrder: 2,
          active: true,
        },
      ],
      questions: [],
    }),
  });
  assert.equal(freeEvtRes.status, 201);
  const freeEvt = await freeEvtRes.json();

  const freeOrderRes = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId: freeEvt.id,
      tierId: 'free-1',
      quantity: 2,
      buyerName: 'Ana Libre',
      buyerWhatsapp: '3201112233',
    }),
  });
  assert.equal(freeOrderRes.status, 201);
  assert.equal((await freeOrderRes.json()).order.status, 'APPROVED');

  const overCapRes = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId: freeEvt.id,
      tierId: 'free-1',
      quantity: 1,
      buyerName: 'Sin Cupo',
      buyerWhatsapp: '3209998877',
    }),
  });
  assert.equal(overCapRes.status, 409);

  // 10. CSV Export contains questionnaire column and buyer data
  const csvRes = await fetch(`${BASE_URL}/api/events/${evt.id}/export`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /María Gómez/);
  assert.match(csvText, /¿Quieres leer en el micrófono abierto\?/);
});

test('Security hardening: CSV injection, re-approve capacity check, and login rate limiting', async () => {
  const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.50' },
    body: JSON.stringify({ mode: 'ADMIN', secret: 'test-admin-secret' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = extractCookie(adminLogin);

  // Create a 1-spot event to test CSV formula neutralization & re-approve capacity check
  const evtRes = await fetch(`${BASE_URL}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      title: 'Evento Seguridad',
      slug: 'evento-seguridad',
      dateIso: '2026-12-12T19:00:00-05:00',
      venueName: 'Sala',
      capacity: 1,
      tiers: [
        {
          id: 'sec-1',
          name: 'GENERAL',
          pricingMode: 'FIXED',
          priceCop: 10000,
          maxPerOrder: 1,
          active: true,
        },
      ],
      questions: [],
    }),
  });
  assert.equal(evtRes.status, 201);
  const secEvt = await evtRes.json();

  // Order A with CSV formula payload in buyerName
  const orderARes = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.51' },
    body: JSON.stringify({
      eventId: secEvt.id,
      tierId: 'sec-1',
      quantity: 1,
      buyerName: '=SUM(1,1)',
      buyerWhatsapp: '3015550001',
    }),
  });
  assert.equal(orderARes.status, 201);
  const orderA = (await orderARes.json()).order;

  // Cancel Order A, then fill the 1 spot with Order B
  const cancelARes = await fetch(`${BASE_URL}/api/orders/${orderA.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ action: 'CANCEL' }),
  });
  assert.equal(cancelARes.status, 200);

  const orderBRes = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.52' },
    body: JSON.stringify({
      eventId: secEvt.id,
      tierId: 'sec-1',
      quantity: 1,
      buyerName: 'Comprador Real',
      buyerWhatsapp: '3015550002',
    }),
  });
  assert.equal(orderBRes.status, 201);

  // Re-approving Order A must fail with 409 because capacity is full
  const reapproveRes = await fetch(`${BASE_URL}/api/orders/${orderA.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ action: 'APPROVE' }),
  });
  assert.equal(reapproveRes.status, 409);

  // CSV export must neutralize '=SUM(1,1)' with leading apostrophe
  const csvRes = await fetch(`${BASE_URL}/api/events/${secEvt.id}/export`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /'=SUM\(1,1\)/);

  // Login brute-force protection: 5 failed attempts -> 6th returns 429
  for (let i = 0; i < 6; i++) {
    const failRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.99' },
      body: JSON.stringify({ mode: 'DOOR', secret: '0000' }),
    });
    assert.equal(failRes.status, i < 5 ? 401 : 429);
  }
});

test('Order activity timeline, cancel reason, and door scan cross-event diagnostics', async () => {
  const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.88' },
    body: JSON.stringify({ mode: 'ADMIN', secret: 'test-admin-secret' }),
  });
  const adminCookie = extractCookie(adminLogin);

  const doorLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.88' },
    body: JSON.stringify({ mode: 'DOOR', secret: '9999' }),
  });
  const doorCookie = extractCookie(doorLogin);

  const createEvRes = (slug, title) =>
    fetch(`${BASE_URL}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        slug,
        title,
        subtitle: '',
        description: '',
        dateIso: '2026-12-20T21:00:00-05:00',
        venueName: 'Clorofila',
        venueAddress: '',
        posterUrl: '',
        capacity: 10,
        isFeatured: false,
        status: 'PUBLISHED',
        tiers: [
          {
            id: `${slug}-t1`,
            name: 'General',
            description: '',
            pricingMode: 'FIXED',
            priceCop: 15000,
            maxPerOrder: 5,
            active: true,
          },
        ],
        questions: [],
      }),
    });

  const evtARes = await createEvRes('diag-evt-a', 'Evento A');
  assert.equal(evtARes.status, 201);
  const evtA = await evtARes.json();

  const evtBRes = await createEvRes('diag-evt-b', 'Evento B');
  assert.equal(evtBRes.status, 201);
  const evtB = await evtBRes.json();

  const ordRes = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': '10.0.0.77',
      'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0 Mobile',
    },
    body: JSON.stringify({
      eventId: evtA.id,
      tierId: 'diag-evt-a-t1',
      quantity: 1,
      buyerName: 'Camila Prueba',
      buyerWhatsapp: '3007778899',
    }),
  });
  assert.equal(ordRes.status, 201);
  const { order } = await ordRes.json();

  // Client activity tracking
  const act1 = await fetch(`${BASE_URL}/api/tickets/${order.qrToken}/activity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventType: 'COPIED_AMOUNT' }),
  });
  assert.equal(act1.status, 200);

  const act2 = await fetch(`${BASE_URL}/api/tickets/${order.qrToken}/activity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventType: 'OPENED_WHATSAPP' }),
  });
  assert.equal(act2.status, 200);

  // Cancel with reason
  const cancelRes = await fetch(`${BASE_URL}/api/orders/${order.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ action: 'CANCEL', reason: 'No envió comprobante' }),
  });
  assert.equal(cancelRes.status, 200);
  const cancelledOrder = await cancelRes.json();
  const types = (cancelledOrder.activity || []).map((a) => a.eventType);
  assert.deepEqual(types, ['CREATED', 'COPIED_AMOUNT', 'OPENED_WHATSAPP', 'CANCELLED']);
  const cancelEvt = cancelledOrder.activity.find((a) => a.eventType === 'CANCELLED');
  assert.match(cancelEvt.detail, /No envió comprobante/);

  // Door scan against wrong event B -> 409 with Evento A hint
  const wrongEvtScan = await fetch(`${BASE_URL}/api/door/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ eventId: evtB.id, query: order.qrToken }),
  });
  assert.equal(wrongEvtScan.status, 409);
  const wrongData = await wrongEvtScan.json();
  assert.match(wrongData.error, /Evento A/);

  // Door scan unknown code -> 404 with scanned preview
  const missingScan = await fetch(`${BASE_URL}/api/door/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: doorCookie },
    body: JSON.stringify({ eventId: evtA.id, query: 'TOKEN-INEXISTENTE' }),
  });
  assert.equal(missingScan.status, 404);
  const missingData = await missingScan.json();
  assert.match(missingData.error, /TOKEN-INEXISTENTE/);
});
