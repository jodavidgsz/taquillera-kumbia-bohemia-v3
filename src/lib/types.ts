export type PricingMode = 'FIXED' | 'VOLUNTARY' | 'FREE';
export type EventStatus = 'PUBLISHED' | 'PAUSED' | 'ENDED';
export type OrderStatus = 'PENDING' | 'APPROVED' | 'CANCELLED';
export type OrderType = 'ONLINE' | 'DOOR_CASH' | 'DOOR_TRANSFER' | 'COURTESY';
export type QuestionType = 'text' | 'select' | 'boolean';
export type AuthRole = 'ADMIN' | 'DOOR';

export interface PaymentAccount {
  label: string;
  value: string;
  holder?: string;
}

export interface OrgSettings {
  orgName: string;
  defaultWhatsapp: string;
  defaultPaymentAccounts: PaymentAccount[];
  defaultPaymentQrUrl: string;
}

export interface TicketTier {
  id: string;
  name: string;
  description?: string;
  pricingMode: PricingMode;
  priceCop: number;
  minAmountCop?: number;
  maxPerOrder: number;
  active: boolean;
}

export interface CustomQuestion {
  id: string;
  label: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
}

export interface EventItem {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  dateIso: string;
  venueName: string;
  venueAddress: string;
  posterUrl: string;
  capacity: number;
  isFeatured: boolean;
  status: EventStatus;
  whatsappOverride: string | null;
  paymentAccountsOverride: PaymentAccount[] | null;
  paymentQrOverride: string | null;
  tiers: TicketTier[];
  questions: CustomQuestion[];
  createdAt: string;
}

export interface EventStats {
  occupiedSpots: number;
  availableSpots: number;
  pendingSpots: number;
  approvedSpots: number;
  checkedInSpots: number;
  pendingOrders: number;
  approvedOrders: number;
  onlineRevenueCop: number;
  doorRevenueCop: number;
  totalRevenueCop: number;
}

export interface EventWithStats extends EventItem {
  stats: EventStats;
  effectiveWhatsapp: string;
  effectivePaymentAccounts: PaymentAccount[];
  effectivePaymentQrUrl: string;
}

export type OrderActivityType =
  | 'CREATED'
  | 'COPIED_AMOUNT'
  | 'COPIED_ACCOUNT'
  | 'OPENED_WHATSAPP'
  | 'VIEWED_TICKET'
  | 'APPROVED'
  | 'CANCELLED'
  | 'CHECKIN'
  | 'CHECKOUT';

export interface OrderActivityItem {
  id: string;
  orderId: string;
  eventType: OrderActivityType;
  label: string;
  detail: string;
  createdAt: string;
}

export interface OrderItem {
  id: string;
  code: string;
  qrToken: string;
  eventId: string;
  tierId: string | null;
  tierName: string;
  buyerName: string;
  buyerWhatsapp: string;
  buyerEmail: string;
  quantity: number;
  checkedInCount: number;
  totalCop: number;
  orderType: OrderType;
  countsTowardCapacity: boolean;
  status: OrderStatus;
  answers: Record<string, string>;
  notes: string;
  createdAt: string;
  approvedAt: string | null;
  cancelledAt: string | null;
  activity?: OrderActivityItem[];
}

export interface TicketPublicView {
  order: OrderItem;
  event: EventWithStats;
}
