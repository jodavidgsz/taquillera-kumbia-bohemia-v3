import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CustomQuestion,
  EventItem,
  EventStats,
  EventStatus,
  EventWithStats,
  OrderActivityItem,
  OrderActivityType,
  OrderItem,
  OrderStatus,
  OrderType,
  OrgSettings,
  PaymentAccount,
  TicketPublicView,
  TicketTier,
} from './types';
import { normalizeColombianPhone, slugify } from './format';

type SqlValue = string | number | null;

interface DbDriver {
  kind: 'sqlite' | 'pg';
  all<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T | undefined>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  transaction<T>(fn: (tx: DbDriver) => Promise<T>): Promise<T>;
}

function toPgSql(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS org_settings (
    id INTEGER PRIMARY KEY,
    org_name TEXT NOT NULL,
    default_whatsapp TEXT NOT NULL,
    default_payment_accounts_json TEXT NOT NULL,
    default_payment_qr_url TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    date_iso TEXT NOT NULL,
    venue_name TEXT NOT NULL,
    venue_address TEXT NOT NULL DEFAULT '',
    poster_url TEXT NOT NULL DEFAULT '',
    capacity INTEGER NOT NULL,
    is_featured INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PUBLISHED',
    whatsapp_override TEXT,
    payment_accounts_override_json TEXT,
    payment_qr_override TEXT,
    tiers_json TEXT NOT NULL,
    questions_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    qr_token TEXT UNIQUE NOT NULL,
    event_id TEXT NOT NULL,
    tier_id TEXT,
    tier_name TEXT NOT NULL,
    buyer_name TEXT NOT NULL,
    buyer_whatsapp TEXT NOT NULL,
    buyer_email TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL,
    checked_in_count INTEGER NOT NULL DEFAULT 0,
    total_cop INTEGER NOT NULL DEFAULT 0,
    order_type TEXT NOT NULL DEFAULT 'ONLINE',
    counts_toward_capacity INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'PENDING',
    answers_json TEXT NOT NULL DEFAULT '{}',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    approved_at TEXT,
    cancelled_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_event_status ON orders(event_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_qr_token ON orders(qr_token)`,
  `CREATE TABLE IF NOT EXISTS order_events (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    label TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_order_events_order_id ON order_events(order_id)`,
];

let cachedDriver: DbDriver | null = null;
let initializedPromise: Promise<void> | null = null;

async function createDriver(): Promise<DbDriver> {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl && (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://'))) {
    const { Pool } = await import('pg');
    const pool = new Pool({
      connectionString: dbUrl,
      ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
    });

    const wrapClient = (client: {
      query: (text: string, values?: SqlValue[]) => Promise<{ rows: Record<string, unknown>[] }>;
    }): DbDriver => ({
      kind: 'pg',
      async all<T>(sql: string, params: SqlValue[] = []) {
        const res = await client.query(toPgSql(sql), params);
        return res.rows as T[];
      },
      async get<T>(sql: string, params: SqlValue[] = []) {
        const res = await client.query(toPgSql(sql), params);
        return res.rows[0] as T | undefined;
      },
      async run(sql: string, params: SqlValue[] = []) {
        await client.query(toPgSql(sql), params);
      },
      async transaction<T>(fn: (tx: DbDriver) => Promise<T>) {
        const conn = await pool.connect();
        try {
          await conn.query('BEGIN');
          const txDriver = wrapClient(conn);
          const result = await fn(txDriver);
          await conn.query('COMMIT');
          return result;
        } catch (err) {
          await conn.query('ROLLBACK');
          throw err;
        } finally {
          conn.release();
        }
      },
    });

    return wrapClient(pool);
  }

  // Default local SQLite using Node 24 built-in node:sqlite
  const dbPath =
    process.env.SQLITE_DB_PATH || path.join(process.cwd(), 'data', 'boleteria.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const sqliteMod = (await import(
    /* webpackIgnore: true */ 'node:sqlite'
  )) as {
    DatabaseSync: new (filePath: string) => {
      exec: (sql: string) => void;
      prepare: (sql: string) => {
        all: (...params: SqlValue[]) => Record<string, unknown>[];
        get: (...params: SqlValue[]) => Record<string, unknown> | undefined;
        run: (...params: SqlValue[]) => void;
      };
    };
  };

  const sqlite = new sqliteMod.DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');

  const driver: DbDriver = {
    kind: 'sqlite',
    async all<T>(sql: string, params: SqlValue[] = []) {
      return sqlite.prepare(sql).all(...params) as T[];
    },
    async get<T>(sql: string, params: SqlValue[] = []) {
      return sqlite.prepare(sql).get(...params) as T | undefined;
    },
    async run(sql: string, params: SqlValue[] = []) {
      sqlite.prepare(sql).run(...params);
    },
    async transaction<T>(fn: (tx: DbDriver) => Promise<T>) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(driver);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return driver;
}

export async function getDb(): Promise<DbDriver> {
  if (!cachedDriver) {
    cachedDriver = await createDriver();
  }
  if (!initializedPromise) {
    initializedPromise = initAndSeed(cachedDriver);
  }
  await initializedPromise;
  return cachedDriver;
}

export function resetDbForTests(): void {
  cachedDriver = null;
  initializedPromise = null;
}

async function initAndSeed(db: DbDriver): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.run(stmt);
  }

  const defaultAccounts: PaymentAccount[] = [
    {
      label: 'LLAVE BBVA (BRE-B / TRANSFERENCIA)',
      value: '@bbva3243450097',
      holder: 'Juan Pablo Pinillos',
    },
  ];
  const defaultPaymentQrUrl = '/payment-qr.png';

  const existingSettings = await db.get<{
    id: number;
    default_payment_accounts_json: string;
    default_payment_qr_url: string;
  }>(
    'SELECT id, default_payment_accounts_json, default_payment_qr_url FROM org_settings WHERE id = 1'
  );
  if (!existingSettings) {
    await db.run(
      `INSERT INTO org_settings (id, org_name, default_whatsapp, default_payment_accounts_json, default_payment_qr_url)
       VALUES (?, ?, ?, ?, ?)`,
      [1, 'POETAS RENACIDXS', '573019035576', JSON.stringify(defaultAccounts), defaultPaymentQrUrl]
    );
  } else {
    const existingAccounts = safeJsonParse<PaymentAccount[]>(
      existingSettings.default_payment_accounts_json,
      []
    );
    const hasLegacyPlaceholder = existingAccounts.some(
      (a) => a.value === '3019035576' || a.value === '000-000000-00'
    );
    if (hasLegacyPlaceholder) {
      await db.run(
        `UPDATE org_settings
         SET default_payment_accounts_json = ?, default_payment_qr_url = ?
         WHERE id = 1`,
        [
          JSON.stringify(defaultAccounts),
          existingSettings.default_payment_qr_url || defaultPaymentQrUrl,
        ]
      );
    }
  }

  const kumbiaTiers: TicketTier[] = [
    {
      id: 'tier-preventa',
      name: 'PREVENTA',
      description: 'Entrada anticipada antes del evento (10K)',
      pricingMode: 'FIXED',
      priceCop: 10000,
      maxPerOrder: 6,
      active: true,
    },
  ];

  const kumbiaQuestions: CustomQuestion[] = [
    {
      id: 'q-mic',
      label: '¿Quieres leer en el micrófono abierto?',
      type: 'boolean',
      required: true,
    },
    {
      id: 'q-canal',
      label: '¿Cómo te enteraste del evento?',
      type: 'select',
      required: false,
      options: ['Instagram', 'WhatsApp', 'Amigo / Voz a voz', 'Web Poetas Renacidxs'],
    },
  ];

  const eventCount = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM events');
  if (!eventCount || Number(eventCount.cnt) === 0) {
    await db.run(
      `INSERT INTO events (
        id, slug, title, subtitle, description, date_iso, venue_name, venue_address,
        poster_url, capacity, is_featured, status, whatsapp_override,
        payment_accounts_override_json, payment_qr_override, tiers_json, questions_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'evt-5-dic-2026',
        '5-diciembre',
        'Kumbia Bohemia Vol. 3',
        'FIESTA DE CUMBIA + VELADA DE POESÍA',
        'Con sección de poesía en vivo: recita tus versos mientras suenan cumbias selectas. Durante la noche habrá micrófono abierto para poemas sobre cumbias instrumentales. En vivo: Pablo Arango, El Insobornable, Caoscarolina, Zykh y La Buha Despierta.',
        '2026-12-05T19:30:00-05:00',
        'Clorofila Taller · Bello, Antioquia',
        'Av. 32 # 57-26, Bello, Antioquia',
        '/events/kumbia-bohemia/poster.jpg',
        40,
        1,
        'PUBLISHED',
        null,
        null,
        null,
        JSON.stringify(kumbiaTiers),
        JSON.stringify(kumbiaQuestions),
        new Date().toISOString(),
      ]
    );
  } else {
    // Upgrade legacy placeholder seed if untouched
    const legacySeed = await db.get<{
      id: string;
      title: string;
      poster_url: string;
      tiers_json: string;
    }>(
      'SELECT id, title, poster_url, tiers_json FROM events WHERE id = ?',
      ['evt-5-dic-2026']
    );
    if (
      legacySeed &&
      legacySeed.title === 'NOCHE DE POESÍA · 5 DE DICIEMBRE' &&
      !legacySeed.poster_url
    ) {
      await db.run(
        `UPDATE events
         SET title = ?, subtitle = ?, description = ?, date_iso = ?,
             venue_name = ?, venue_address = ?, poster_url = ?, capacity = ?, tiers_json = ?
         WHERE id = ?`,
        [
          'Kumbia Bohemia Vol. 3',
          'FIESTA DE CUMBIA + VELADA DE POESÍA',
          'Con sección de poesía en vivo: recita tus versos mientras suenan cumbias selectas. Durante la noche habrá micrófono abierto para poemas sobre cumbias instrumentales. En vivo: Pablo Arango, El Insobornable, Caoscarolina, Zykh y La Buha Despierta.',
          '2026-12-05T19:30:00-05:00',
          'Clorofila Taller · Bello, Antioquia',
          'Av. 32 # 57-26, Bello, Antioquia',
          '/events/kumbia-bohemia/poster.jpg',
          40,
          JSON.stringify(kumbiaTiers),
          'evt-5-dic-2026',
        ]
      );
    } else if (legacySeed?.tiers_json) {
      const removedIds = new Set(['tier-voluntario', 'tier-puerta', 'tier-general']);
      const existingTiers = safeJsonParse<TicketTier[]>(legacySeed.tiers_json, []);
      const filteredTiers = existingTiers.filter((t) => !removedIds.has(t.id));
      if (filteredTiers.length !== existingTiers.length) {
        await db.run('UPDATE events SET tiers_json = ? WHERE id = ?', [
          JSON.stringify(filteredTiers),
          'evt-5-dic-2026',
        ]);
      }
    }
  }
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapEventRow(row: Record<string, unknown>): EventItem {
  return {
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    subtitle: String(row.subtitle || ''),
    description: String(row.description || ''),
    dateIso: String(row.date_iso),
    venueName: String(row.venue_name),
    venueAddress: String(row.venue_address || ''),
    posterUrl: String(row.poster_url || ''),
    capacity: Number(row.capacity),
    isFeatured: Boolean(Number(row.is_featured)),
    status: String(row.status) as EventStatus,
    whatsappOverride: row.whatsapp_override ? String(row.whatsapp_override) : null,
    paymentAccountsOverride: row.payment_accounts_override_json
      ? safeJsonParse<PaymentAccount[]>(String(row.payment_accounts_override_json), [])
      : null,
    paymentQrOverride: row.payment_qr_override ? String(row.payment_qr_override) : null,
    tiers: safeJsonParse<TicketTier[]>(String(row.tiers_json), []),
    questions: safeJsonParse<CustomQuestion[]>(String(row.questions_json), []),
    createdAt: String(row.created_at),
  };
}

function mapOrderRow(row: Record<string, unknown>): OrderItem {
  return {
    id: String(row.id),
    code: String(row.code),
    qrToken: String(row.qr_token),
    eventId: String(row.event_id),
    tierId: row.tier_id ? String(row.tier_id) : null,
    tierName: String(row.tier_name),
    buyerName: String(row.buyer_name),
    buyerWhatsapp: String(row.buyer_whatsapp),
    buyerEmail: String(row.buyer_email || ''),
    quantity: Number(row.quantity),
    checkedInCount: Number(row.checked_in_count || 0),
    totalCop: Number(row.total_cop || 0),
    orderType: String(row.order_type) as OrderType,
    countsTowardCapacity: Boolean(Number(row.counts_toward_capacity)),
    status: String(row.status) as OrderStatus,
    answers: safeJsonParse<Record<string, string>>(String(row.answers_json || '{}'), {}),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
  };
}

function mapOrderActivityRow(row: Record<string, unknown>): OrderActivityItem {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    eventType: String(row.event_type) as OrderActivityType,
    label: String(row.label),
    detail: String(row.detail || ''),
    createdAt: String(row.created_at),
  };
}

async function recordOrderActivityTx(
  db: DbDriver,
  orderId: string,
  eventType: OrderActivityType,
  label: string,
  detail = '',
  createdAt = new Date().toISOString()
): Promise<void> {
  const id = `evt-${crypto.randomUUID().slice(0, 12)}`;
  await db.run(
    `INSERT INTO order_events (id, order_id, event_type, label, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, orderId, eventType, label, detail.slice(0, 240), createdAt]
  );
}

async function attachActivityToOrders(db: DbDriver, orders: OrderItem[]): Promise<OrderItem[]> {
  if (orders.length === 0) return orders;
  const placeholders = orders.map(() => '?').join(', ');
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM order_events WHERE order_id IN (${placeholders}) ORDER BY created_at ASC`,
    orders.map((o) => o.id)
  );
  const byOrder = new Map<string, OrderActivityItem[]>();
  for (const r of rows) {
    const item = mapOrderActivityRow(r);
    const list = byOrder.get(item.orderId) || [];
    list.push(item);
    byOrder.set(item.orderId, list);
  }
  return orders.map((o) => ({
    ...o,
    activity: byOrder.get(o.id) || [],
  }));
}

const CLIENT_ACTIVITY_LABELS: Partial<Record<OrderActivityType, string>> = {
  COPIED_AMOUNT: 'Copió el valor a transferir',
  COPIED_ACCOUNT: 'Copió los datos de la cuenta',
  OPENED_WHATSAPP: 'Tocó "Enviar comprobante por WhatsApp"',
  VIEWED_TICKET: 'Abrió el enlace de su boleta',
};

export async function recordClientOrderActivityByToken(
  token: string,
  eventType: OrderActivityType,
  detail = ''
): Promise<boolean> {
  const label = CLIENT_ACTIVITY_LABELS[eventType];
  if (!label) {
    throw new DomainError('Tipo de actividad inválido.', 400);
  }
  const db = await getDb();
  const orderRow = await db.get<{ id: string }>(
    'SELECT id FROM orders WHERE qr_token = ?',
    [token]
  );
  if (!orderRow) return false;
  await recordOrderActivityTx(db, String(orderRow.id), eventType, label, detail);
  return true;
}

export async function getOrgSettings(): Promise<OrgSettings> {
  const db = await getDb();
  const row = await db.get<Record<string, unknown>>(
    'SELECT * FROM org_settings WHERE id = 1'
  );
  if (!row) {
    return {
      orgName: 'POETAS RENACIDXS',
      defaultWhatsapp: '573019035576',
      defaultPaymentAccounts: [],
      defaultPaymentQrUrl: '',
    };
  }
  return {
    orgName: String(row.org_name),
    defaultWhatsapp: String(row.default_whatsapp),
    defaultPaymentAccounts: safeJsonParse<PaymentAccount[]>(
      String(row.default_payment_accounts_json),
      []
    ),
    defaultPaymentQrUrl: String(row.default_payment_qr_url || ''),
  };
}

export async function updateOrgSettings(input: OrgSettings): Promise<OrgSettings> {
  const db = await getDb();
  await db.run(
    `UPDATE org_settings
     SET org_name = ?, default_whatsapp = ?, default_payment_accounts_json = ?, default_payment_qr_url = ?
     WHERE id = 1`,
    [
      input.orgName.trim() || 'POETAS RENACIDXS',
      input.defaultWhatsapp.replace(/\D/g, '') || '573019035576',
      JSON.stringify(input.defaultPaymentAccounts || []),
      input.defaultPaymentQrUrl || '',
    ]
  );
  return getOrgSettings();
}

async function computeEventStats(db: DbDriver, event: EventItem): Promise<EventStats> {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT status, order_type, counts_toward_capacity, quantity, checked_in_count, total_cop
     FROM orders WHERE event_id = ?`,
    [event.id]
  );

  let occupiedSpots = 0;
  let pendingSpots = 0;
  let approvedSpots = 0;
  let checkedInSpots = 0;
  let pendingOrders = 0;
  let approvedOrders = 0;
  let onlineRevenueCop = 0;
  let doorRevenueCop = 0;

  for (const r of rows) {
    const status = String(r.status) as OrderStatus;
    const qty = Number(r.quantity);
    const checked = Number(r.checked_in_count || 0);
    const total = Number(r.total_cop || 0);
    const countsCap = Boolean(Number(r.counts_toward_capacity));
    const type = String(r.order_type) as OrderType;

    if (status === 'PENDING') {
      pendingSpots += qty;
      pendingOrders += 1;
      if (countsCap) occupiedSpots += qty;
    } else if (status === 'APPROVED') {
      approvedSpots += qty;
      approvedOrders += 1;
      checkedInSpots += checked;
      if (countsCap) occupiedSpots += qty;
      if (type === 'DOOR_CASH' || type === 'DOOR_TRANSFER') {
        doorRevenueCop += total;
      } else if (type === 'ONLINE') {
        onlineRevenueCop += total;
      }
    }
  }

  return {
    occupiedSpots,
    availableSpots: Math.max(0, event.capacity - occupiedSpots),
    pendingSpots,
    approvedSpots,
    checkedInSpots,
    pendingOrders,
    approvedOrders,
    onlineRevenueCop,
    doorRevenueCop,
    totalRevenueCop: onlineRevenueCop + doorRevenueCop,
  };
}

function hydrateEvent(
  event: EventItem,
  stats: EventStats,
  settings: OrgSettings
): EventWithStats {
  return {
    ...event,
    stats,
    effectiveWhatsapp: event.whatsappOverride || settings.defaultWhatsapp,
    effectivePaymentAccounts:
      event.paymentAccountsOverride && event.paymentAccountsOverride.length > 0
        ? event.paymentAccountsOverride
        : settings.defaultPaymentAccounts,
    effectivePaymentQrUrl:
      event.paymentQrOverride !== null && event.paymentQrOverride !== ''
        ? event.paymentQrOverride
        : settings.defaultPaymentQrUrl,
  };
}

export function toPublicEventView(event: EventWithStats) {
  return {
    ...event,
    stats: {
      occupiedSpots: event.stats.occupiedSpots,
      availableSpots: event.stats.availableSpots,
    },
  };
}

export async function listEvents(includeAll = false): Promise<EventWithStats[]> {
  const db = await getDb();
  const settings = await getOrgSettings();
  const rows = includeAll
    ? await db.all<Record<string, unknown>>(
        'SELECT * FROM events ORDER BY is_featured DESC, date_iso ASC'
      )
    : await db.all<Record<string, unknown>>(
        `SELECT * FROM events WHERE status IN ('PUBLISHED', 'PAUSED') ORDER BY is_featured DESC, date_iso ASC`
      );

  const result: EventWithStats[] = [];
  for (const r of rows) {
    const evt = mapEventRow(r);
    const stats = await computeEventStats(db, evt);
    result.push(hydrateEvent(evt, stats, settings));
  }
  return result;
}

export async function getEventBySlug(slug: string): Promise<EventWithStats | null> {
  const db = await getDb();
  const row = await db.get<Record<string, unknown>>(
    'SELECT * FROM events WHERE slug = ?',
    [slug]
  );
  if (!row) return null;
  const settings = await getOrgSettings();
  const evt = mapEventRow(row);
  const stats = await computeEventStats(db, evt);
  return hydrateEvent(evt, stats, settings);
}

export async function getEventById(id: string): Promise<EventWithStats | null> {
  const db = await getDb();
  const row = await db.get<Record<string, unknown>>(
    'SELECT * FROM events WHERE id = ?',
    [id]
  );
  if (!row) return null;
  const settings = await getOrgSettings();
  const evt = mapEventRow(row);
  const stats = await computeEventStats(db, evt);
  return hydrateEvent(evt, stats, settings);
}

export interface UpsertEventInput {
  id?: string;
  slug?: string;
  title: string;
  subtitle?: string;
  description?: string;
  dateIso: string;
  venueName: string;
  venueAddress?: string;
  posterUrl?: string;
  capacity: number;
  isFeatured?: boolean;
  status?: EventStatus;
  whatsappOverride?: string | null;
  paymentAccountsOverride?: PaymentAccount[] | null;
  paymentQrOverride?: string | null;
  tiers: TicketTier[];
  questions: CustomQuestion[];
}

export async function upsertEvent(input: UpsertEventInput): Promise<EventWithStats> {
  const db = await getDb();
  const id = input.id || `evt-${crypto.randomUUID().slice(0, 8)}`;
  const cleanSlug = slugify(input.slug || input.title) || id;
  const now = new Date().toISOString();

  if (input.isFeatured) {
    await db.run('UPDATE events SET is_featured = 0 WHERE id != ?', [id]);
  }

  const existing = await db.get<{ id: string }>('SELECT id FROM events WHERE id = ?', [id]);

  if (existing) {
    await db.run(
      `UPDATE events SET
        slug = ?, title = ?, subtitle = ?, description = ?, date_iso = ?,
        venue_name = ?, venue_address = ?, poster_url = ?, capacity = ?,
        is_featured = ?, status = ?, whatsapp_override = ?,
        payment_accounts_override_json = ?, payment_qr_override = ?,
        tiers_json = ?, questions_json = ?
       WHERE id = ?`,
      [
        cleanSlug,
        input.title.trim(),
        (input.subtitle || '').trim(),
        (input.description || '').trim(),
        input.dateIso,
        input.venueName.trim(),
        (input.venueAddress || '').trim(),
        input.posterUrl || '',
        Math.max(1, Number(input.capacity) || 40),
        input.isFeatured ? 1 : 0,
        input.status || 'PUBLISHED',
        input.whatsappOverride ? input.whatsappOverride.replace(/\D/g, '') : null,
        input.paymentAccountsOverride && input.paymentAccountsOverride.length > 0
          ? JSON.stringify(input.paymentAccountsOverride)
          : null,
        input.paymentQrOverride || null,
        JSON.stringify(input.tiers),
        JSON.stringify(input.questions),
        id,
      ]
    );
  } else {
    await db.run(
      `INSERT INTO events (
        id, slug, title, subtitle, description, date_iso, venue_name, venue_address,
        poster_url, capacity, is_featured, status, whatsapp_override,
        payment_accounts_override_json, payment_qr_override, tiers_json, questions_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        cleanSlug,
        input.title.trim(),
        (input.subtitle || '').trim(),
        (input.description || '').trim(),
        input.dateIso,
        input.venueName.trim(),
        (input.venueAddress || '').trim(),
        input.posterUrl || '',
        Math.max(1, Number(input.capacity) || 40),
        input.isFeatured ? 1 : 0,
        input.status || 'PUBLISHED',
        input.whatsappOverride ? input.whatsappOverride.replace(/\D/g, '') : null,
        input.paymentAccountsOverride && input.paymentAccountsOverride.length > 0
          ? JSON.stringify(input.paymentAccountsOverride)
          : null,
        input.paymentQrOverride || null,
        JSON.stringify(input.tiers),
        JSON.stringify(input.questions),
        now,
      ]
    );
  }

  const updated = await getEventById(id);
  if (!updated) throw new Error('No se pudo guardar el evento');
  return updated;
}

export async function deleteEvent(id: string): Promise<void> {
  const db = await getDb();
  await db.run('DELETE FROM orders WHERE event_id = ?', [id]);
  await db.run('DELETE FROM events WHERE id = ?', [id]);
}

async function generateNextOrderCode(tx: DbDriver): Promise<string> {
  const row = await tx.get<{ total: number }>(
    "SELECT COALESCE(SUM(quantity), 0) as total FROM orders WHERE status != 'CANCELLED' AND counts_toward_capacity = 1"
  );
  // Arranca desde la 11 (10 boletas base cubiertas + boletas acumuladas + 1)
  let num = 10 + Number(row?.total || 0) + 1;
  while (true) {
    const candidate = `PR-${String(num).padStart(3, '0')}`;
    const clash = await tx.get<{ id: string }>(
      'SELECT id FROM orders WHERE code = ?',
      [candidate]
    );
    if (!clash) return candidate;
    num += 1;
  }
}

export class DomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface CreateOnlineOrderInput {
  eventId: string;
  tierId: string;
  quantity: number;
  voluntaryAmountCop?: number;
  buyerName: string;
  buyerWhatsapp: string;
  buyerEmail?: string;
  answers?: Record<string, string>;
  deviceInfo?: string;
}

export async function createOrderAtomic(
  input: CreateOnlineOrderInput
): Promise<{ order: OrderItem; event: EventWithStats }> {
  const db = await getDb();
  const settings = await getOrgSettings();

  const quantity = Math.floor(Number(input.quantity));
  if (!Number.isFinite(quantity) || quantity < 1) {
    throw new DomainError('La cantidad debe ser al menos 1.');
  }

  const buyerName = input.buyerName.trim();
  if (buyerName.length < 3) {
    throw new DomainError('Ingresa tu nombre completo.');
  }

  const phone = normalizeColombianPhone(input.buyerWhatsapp);
  if (phone.length < 10) {
    throw new DomainError('Ingresa un número de WhatsApp válido de 10 dígitos.');
  }

  const created = await db.transaction(async (tx) => {
    const lockSql =
      tx.kind === 'pg'
        ? 'SELECT * FROM events WHERE id = ? FOR UPDATE'
        : 'SELECT * FROM events WHERE id = ?';
    const eventRow = await tx.get<Record<string, unknown>>(lockSql, [input.eventId]);
    if (!eventRow) throw new DomainError('Evento no encontrado.', 404);

    const event = mapEventRow(eventRow);
    if (event.status !== 'PUBLISHED') {
      throw new DomainError('Las inscripciones para este evento están pausadas o cerradas.', 409);
    }

    const tier = event.tiers.find((t) => t.id === input.tierId && t.active);
    if (!tier) {
      throw new DomainError('La tarifa seleccionada ya no está disponible.', 400);
    }

    if (quantity > (tier.maxPerOrder || 10)) {
      throw new DomainError(`Máximo ${tier.maxPerOrder} boletas por reserva en esta tarifa.`, 400);
    }

    // Validate required custom questions
    const answers = input.answers || {};
    for (const q of event.questions) {
      if (q.required && !String(answers[q.id] || '').trim()) {
        throw new DomainError(`Responde la pregunta obligatoria: "${q.label}"`, 400);
      }
    }

    // Atomic capacity check
    const capRow = await tx.get<{ occupied: number }>(
      `SELECT COALESCE(SUM(quantity), 0) as occupied
       FROM orders
       WHERE event_id = ? AND status IN ('PENDING', 'APPROVED') AND counts_toward_capacity = 1`,
      [event.id]
    );
    const occupied = Number(capRow?.occupied || 0);
    const available = Math.max(0, event.capacity - occupied);
    if (quantity > available) {
      throw new DomainError(
        available === 0
          ? '¡Aforo agotado para este evento!'
          : `Solo quedan ${available} cupo(s) disponibles.`,
        409
      );
    }

    // Compute exact total
    let totalCop = 0;
    if (tier.pricingMode === 'FIXED') {
      totalCop = tier.priceCop * quantity;
    } else if (tier.pricingMode === 'VOLUNTARY') {
      const amount = Math.floor(Number(input.voluntaryAmountCop ?? tier.priceCop));
      const min = tier.minAmountCop || 0;
      if (!Number.isFinite(amount) || amount < min) {
        throw new DomainError(`El aporte mínimo para esta entrada es $${min.toLocaleString('es-CO')}.`, 400);
      }
      totalCop = amount;
    } else {
      totalCop = 0;
    }

    const now = new Date().toISOString();
    const isAutoApproved = totalCop === 0;
    const status: OrderStatus = isAutoApproved ? 'APPROVED' : 'PENDING';
    const id = `ord-${crypto.randomUUID().slice(0, 10)}`;
    const code = await generateNextOrderCode(tx);
    const qrToken = crypto.randomBytes(18).toString('base64url');

    await tx.run(
      `INSERT INTO orders (
        id, code, qr_token, event_id, tier_id, tier_name, buyer_name, buyer_whatsapp,
        buyer_email, quantity, checked_in_count, total_cop, order_type, counts_toward_capacity,
        status, answers_json, notes, created_at, approved_at, cancelled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        code,
        qrToken,
        event.id,
        tier.id,
        tier.name,
        buyerName,
        phone,
        (input.buyerEmail || '').trim(),
        quantity,
        0,
        totalCop,
        'ONLINE',
        1,
        status,
        JSON.stringify(answers),
        '',
        now,
        isAutoApproved ? now : null,
        null,
      ]
    );

    const deviceNote = input.deviceInfo?.trim() ? ` · ${input.deviceInfo.trim()}` : '';
    await recordOrderActivityTx(
      tx,
      id,
      'CREATED',
      isAutoApproved
        ? 'Reserva creada y aprobada automáticamente'
        : 'Reserva creada en línea (pendiente de pago)',
      `${tier.name} × ${quantity}${deviceNote}`,
      now
    );

    const inserted = await tx.get<Record<string, unknown>>(
      'SELECT * FROM orders WHERE id = ?',
      [id]
    );
    const stats = await computeEventStats(tx, event);
    const [orderWithActivity] = await attachActivityToOrders(tx, [mapOrderRow(inserted!)]);
    return {
      order: orderWithActivity,
      event: hydrateEvent(event, stats, settings),
    };
  });

  return created;
}

export async function listOrders(eventId?: string, status?: OrderStatus): Promise<OrderItem[]> {
  const db = await getDb();
  const clauses: string[] = [];
  const params: SqlValue[] = [];
  if (eventId) {
    clauses.push('event_id = ?');
    params.push(eventId);
  }
  if (status) {
    clauses.push('status = ?');
    params.push(status);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM orders ${where} ORDER BY created_at DESC`,
    params
  );
  return attachActivityToOrders(db, rows.map(mapOrderRow));
}

export async function updateOrderStatus(
  orderId: string,
  action: 'APPROVE' | 'CANCEL',
  reason?: string,
  actorLabel = 'Admin'
): Promise<OrderItem> {
  const db = await getDb();
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    const lockSql =
      tx.kind === 'pg'
        ? 'SELECT * FROM orders WHERE id = ? FOR UPDATE'
        : 'SELECT * FROM orders WHERE id = ?';
    const existingRow = await tx.get<Record<string, unknown>>(lockSql, [orderId]);
    if (!existingRow) throw new DomainError('Orden no encontrada.', 404);
    const existing = mapOrderRow(existingRow);

    if (action === 'APPROVE') {
      if (existing.status === 'CANCELLED' && existing.countsTowardCapacity) {
        const evtLockSql =
          tx.kind === 'pg'
            ? 'SELECT capacity FROM events WHERE id = ? FOR UPDATE'
            : 'SELECT capacity FROM events WHERE id = ?';
        const evtRow = await tx.get<{ capacity: number }>(evtLockSql, [existing.eventId]);
        if (!evtRow) throw new DomainError('Evento no encontrado.', 404);

        const capRow = await tx.get<{ occupied: number }>(
          `SELECT COALESCE(SUM(quantity), 0) as occupied
           FROM orders
           WHERE event_id = ? AND status IN ('PENDING', 'APPROVED') AND counts_toward_capacity = 1`,
          [existing.eventId]
        );
        const available = Math.max(0, Number(evtRow.capacity) - Number(capRow?.occupied || 0));
        if (existing.quantity > available) {
          throw new DomainError(
            available === 0
              ? 'No se puede re-aprobar: el aforo ya está agotado.'
              : `No se puede re-aprobar: solo quedan ${available} cupo(s) disponibles.`,
            409
          );
        }
      }
      await tx.run(
        `UPDATE orders SET status = 'APPROVED', approved_at = ?, cancelled_at = NULL WHERE id = ?`,
        [now, orderId]
      );
      await recordOrderActivityTx(
        tx,
        orderId,
        'APPROVED',
        'Pago aprobado',
        `Por ${actorLabel}`,
        now
      );
    } else {
      const cleanReason = (reason || '').trim();
      await tx.run(
        `UPDATE orders SET status = 'CANCELLED', cancelled_at = ? WHERE id = ?`,
        [now, orderId]
      );
      await recordOrderActivityTx(
        tx,
        orderId,
        'CANCELLED',
        'Reserva cancelada',
        `Por ${actorLabel}${cleanReason ? ` · Motivo: ${cleanReason}` : ''}`,
        now
      );
    }

    const updated = await tx.get<Record<string, unknown>>(
      'SELECT * FROM orders WHERE id = ?',
      [orderId]
    );
    const [orderWithActivity] = await attachActivityToOrders(tx, [mapOrderRow(updated!)]);
    return orderWithActivity;
  });
}

export async function createCourtesyOrder(input: {
  eventId: string;
  buyerName: string;
  buyerWhatsapp?: string;
  quantity: number;
  countsTowardCapacity: boolean;
  notes?: string;
}): Promise<OrderItem> {
  const db = await getDb();
  const quantity = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const buyerName = input.buyerName.trim();
  if (buyerName.length < 2) throw new DomainError('Ingresa el nombre del invitado.');

  return db.transaction(async (tx) => {
    const eventRow = await tx.get<Record<string, unknown>>(
      'SELECT * FROM events WHERE id = ?',
      [input.eventId]
    );
    if (!eventRow) throw new DomainError('Evento no encontrado.', 404);
    const event = mapEventRow(eventRow);

    if (input.countsTowardCapacity) {
      const capRow = await tx.get<{ occupied: number }>(
        `SELECT COALESCE(SUM(quantity), 0) as occupied
         FROM orders
         WHERE event_id = ? AND status IN ('PENDING', 'APPROVED') AND counts_toward_capacity = 1`,
        [event.id]
      );
      const available = Math.max(0, event.capacity - Number(capRow?.occupied || 0));
      if (quantity > available) {
        throw new DomainError(`Solo quedan ${available} cupos disponibles en el aforo.`, 409);
      }
    }

    const now = new Date().toISOString();
    const id = `ord-${crypto.randomUUID().slice(0, 10)}`;
    const code = await generateNextOrderCode(tx);
    const qrToken = crypto.randomBytes(18).toString('base64url');

    await tx.run(
      `INSERT INTO orders (
        id, code, qr_token, event_id, tier_id, tier_name, buyer_name, buyer_whatsapp,
        buyer_email, quantity, checked_in_count, total_cop, order_type, counts_toward_capacity,
        status, answers_json, notes, created_at, approved_at, cancelled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        code,
        qrToken,
        event.id,
        null,
        'CORTESÍA',
        buyerName,
        normalizeColombianPhone(input.buyerWhatsapp || ''),
        '',
        quantity,
        0,
        0,
        'COURTESY',
        input.countsTowardCapacity ? 1 : 0,
        'APPROVED',
        '{}',
        (input.notes || '').trim(),
        now,
        now,
        null,
      ]
    );

    await recordOrderActivityTx(
      tx,
      id,
      'CREATED',
      'Cortesía emitida por administración',
      `${quantity} cupo(s)`,
      now
    );

    const inserted = await tx.get<Record<string, unknown>>(
      'SELECT * FROM orders WHERE id = ?',
      [id]
    );
    const [orderWithActivity] = await attachActivityToOrders(tx, [mapOrderRow(inserted!)]);
    return orderWithActivity;
  });
}

export async function createDoorSaleOrder(input: {
  eventId: string;
  buyerName?: string;
  quantity: number;
  unitPriceCop: number;
  paymentMethod: 'DOOR_CASH' | 'DOOR_TRANSFER';
  notes?: string;
}): Promise<OrderItem> {
  const db = await getDb();
  const quantity = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitPrice = Math.max(0, Math.floor(Number(input.unitPriceCop) || 0));

  return db.transaction(async (tx) => {
    const eventRow = await tx.get<Record<string, unknown>>(
      'SELECT * FROM events WHERE id = ?',
      [input.eventId]
    );
    if (!eventRow) throw new DomainError('Evento no encontrado.', 404);
    const event = mapEventRow(eventRow);

    const capRow = await tx.get<{ occupied: number }>(
      `SELECT COALESCE(SUM(quantity), 0) as occupied
       FROM orders
       WHERE event_id = ? AND status IN ('PENDING', 'APPROVED') AND counts_toward_capacity = 1`,
      [event.id]
    );
    const available = Math.max(0, event.capacity - Number(capRow?.occupied || 0));
    if (quantity > available) {
      throw new DomainError(
        available === 0
          ? 'Aforo agotado. No hay cupos disponibles.'
          : `Solo quedan ${available} cupos disponibles.`,
        409
      );
    }

    const now = new Date().toISOString();
    const id = `ord-${crypto.randomUUID().slice(0, 10)}`;
    const code = await generateNextOrderCode(tx);
    const qrToken = crypto.randomBytes(18).toString('base64url');
    const totalCop = unitPrice * quantity;

    await tx.run(
      `INSERT INTO orders (
        id, code, qr_token, event_id, tier_id, tier_name, buyer_name, buyer_whatsapp,
        buyer_email, quantity, checked_in_count, total_cop, order_type, counts_toward_capacity,
        status, answers_json, notes, created_at, approved_at, cancelled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        code,
        qrToken,
        event.id,
        null,
        input.paymentMethod === 'DOOR_CASH' ? 'TAQUILLA (EFECTIVO)' : 'TAQUILLA (TRANSF.)',
        (input.buyerName || '').trim() || `Taquilla #${code}`,
        '',
        '',
        quantity,
        quantity, // Already entered at the door
        totalCop,
        input.paymentMethod,
        1,
        'APPROVED',
        '{}',
        (input.notes || '').trim(),
        now,
        now,
        null,
      ]
    );

    await recordOrderActivityTx(
      tx,
      id,
      'CREATED',
      'Venta en taquilla registrada e ingresada',
      `${quantity} cupo(s) · ${input.paymentMethod === 'DOOR_CASH' ? 'Efectivo' : 'Transferencia'}`,
      now
    );

    const inserted = await tx.get<Record<string, unknown>>(
      'SELECT * FROM orders WHERE id = ?',
      [id]
    );
    const [orderWithActivity] = await attachActivityToOrders(tx, [mapOrderRow(inserted!)]);
    return orderWithActivity;
  });
}

export async function getTicketPublicView(token: string): Promise<TicketPublicView | null> {
  const db = await getDb();
  const orderRow = await db.get<Record<string, unknown>>(
    'SELECT * FROM orders WHERE qr_token = ?',
    [token]
  );
  if (!orderRow) return null;
  const order = mapOrderRow(orderRow);
  const event = await getEventById(order.eventId);
  if (!event) return null;
  return { order, event };
}

export type DoorScanLookupResult =
  | { kind: 'FOUND'; order: OrderItem }
  | { kind: 'WRONG_EVENT'; eventId: string; eventTitle: string }
  | { kind: 'NOT_FOUND' };

function parseDoorScanQuery(rawQuery: string): { token: string; normalizedCode: string } | null {
  const q = rawQuery.trim();
  if (!q) return null;

  let extracted = q.includes('/boleta/')
    ? q.split('/boleta/').pop()?.split(/[?#]/)[0] || q
    : q;
  try {
    extracted = decodeURIComponent(extracted);
  } catch {
    // keep raw extracted if malformed URI sequence
  }
  extracted = extracted.trim();
  const normalizedCode = q.replace(/^#/, '').trim().toUpperCase();
  return { token: extracted, normalizedCode };
}

export async function lookupOrderForDoorDetailed(
  eventId: string,
  rawQuery: string
): Promise<DoorScanLookupResult> {
  const parsed = parseDoorScanQuery(rawQuery);
  if (!parsed) return { kind: 'NOT_FOUND' };

  const db = await getDb();
  const row = await db.get<Record<string, unknown>>(
    `SELECT * FROM orders
     WHERE event_id = ? AND (qr_token = ? OR UPPER(code) = ?)`,
    [eventId, parsed.token, parsed.normalizedCode]
  );
  if (row) {
    const [orderWithActivity] = await attachActivityToOrders(db, [mapOrderRow(row)]);
    return { kind: 'FOUND', order: orderWithActivity };
  }

  // Check if the ticket exists in a different event so door staff gets an actionable hint
  const other = await db.get<{ event_id: string; event_title: string | null }>(
    `SELECT o.event_id, e.title AS event_title
     FROM orders o
     LEFT JOIN events e ON e.id = o.event_id
     WHERE o.qr_token = ? OR UPPER(o.code) = ?
     LIMIT 1`,
    [parsed.token, parsed.normalizedCode]
  );
  if (other) {
    return {
      kind: 'WRONG_EVENT',
      eventId: String(other.event_id),
      eventTitle: other.event_title ? String(other.event_title) : 'Otro evento',
    };
  }

  return { kind: 'NOT_FOUND' };
}

export async function lookupOrderForDoor(
  eventId: string,
  rawQuery: string
): Promise<OrderItem | null> {
  const res = await lookupOrderForDoorDetailed(eventId, rawQuery);
  return res.kind === 'FOUND' ? res.order : null;
}

export async function applyCheckinDelta(
  orderId: string,
  delta: number,
  actorLabel = 'Puerta'
): Promise<OrderItem> {
  const db = await getDb();
  const step = Math.trunc(Number(delta));
  if (!Number.isFinite(step) || step === 0) {
    throw new DomainError('Cantidad de ingreso inválida.');
  }

  return db.transaction(async (tx) => {
    const lockSql =
      tx.kind === 'pg'
        ? 'SELECT * FROM orders WHERE id = ? FOR UPDATE'
        : 'SELECT * FROM orders WHERE id = ?';
    const row = await tx.get<Record<string, unknown>>(lockSql, [orderId]);
    if (!row) throw new DomainError('Boleta no encontrada.', 404);
    const order = mapOrderRow(row);

    if (order.status === 'PENDING') {
      throw new DomainError('ORDEN PENDIENTE DE PAGO — No está aprobada.', 403);
    }
    if (order.status === 'CANCELLED') {
      throw new DomainError('RESERVA CANCELADA — Boleta inválida.', 403);
    }

    const nextCount = order.checkedInCount + step;
    if (step > 0 && nextCount > order.quantity) {
      throw new DomainError(
        order.checkedInCount >= order.quantity
          ? `YA INGRESARON TODOS LOS CUPOS (${order.checkedInCount}/${order.quantity}).`
          : `Solo quedan ${order.quantity - order.checkedInCount} cupo(s) por ingresar en este QR.`,
        409
      );
    }
    if (nextCount < 0) {
      throw new DomainError('El conteo de ingresos no puede ser menor que 0.', 400);
    }

    await tx.run('UPDATE orders SET checked_in_count = ? WHERE id = ?', [nextCount, orderId]);
    await recordOrderActivityTx(
      tx,
      orderId,
      step > 0 ? 'CHECKIN' : 'CHECKOUT',
      step > 0
        ? `Ingreso en puerta (+${step})`
        : `Reversión de ingreso en puerta (${step})`,
      `Por ${actorLabel} · Ingresados: ${nextCount}/${order.quantity}`
    );
    const updated = await tx.get<Record<string, unknown>>(
      'SELECT * FROM orders WHERE id = ?',
      [orderId]
    );
    const [orderWithActivity] = await attachActivityToOrders(tx, [mapOrderRow(updated!)]);
    return orderWithActivity;
  });
}

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function buildEventCsv(eventId: string): Promise<{ filename: string; csv: string }> {
  const event = await getEventById(eventId);
  if (!event) throw new DomainError('Evento no encontrado.', 404);
  const orders = await listOrders(eventId);

  const headers = [
    'Codigo',
    'Estado',
    'Tipo',
    'Nombre',
    'WhatsApp',
    'Correo',
    'Tarifa',
    'Cupos',
    'Ingresados',
    'Total_COP',
    'Fecha_Reserva',
    'Notas',
    ...event.questions.map((q) => q.label),
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const o of orders) {
    const row = [
      o.code,
      o.status,
      o.orderType,
      o.buyerName,
      o.buyerWhatsapp,
      o.buyerEmail,
      o.tierName,
      o.quantity,
      o.checkedInCount,
      o.totalCop,
      o.createdAt,
      o.notes,
      ...event.questions.map((q) => o.answers[q.id] || ''),
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return {
    filename: `asistentes-${event.slug}.csv`,
    csv: '\uFEFF' + lines.join('\r\n'),
  };
}
