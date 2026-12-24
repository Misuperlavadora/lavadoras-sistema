export const ORDER_STATUS = Object.freeze({
  QUEUED: "queued",
  AWAITING_AGREED_DATE: "awaiting_agreed_date",
  EN_ROUTE: "en_route",
  ACTIVE_RENTAL: "active_rental",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});

export const ORDER_STATUS_LABELS = Object.freeze({
  queued: "En cola",
  awaiting_agreed_date: "En espera de fecha acordada",
  en_route: "En camino",
  active_rental: "En uso",
  completed: "Retirada / Cerrada",
  cancelled: "Cancelada",
});

export const ADMIN_ALLOWED_TRANSITIONS = Object.freeze({
  queued: ["awaiting_agreed_date", "en_route", "cancelled"],
  awaiting_agreed_date: ["queued", "en_route", "cancelled"],
  en_route: ["active_rental", "awaiting_agreed_date", "cancelled"],
  active_rental: ["completed"],
  completed: [],
  cancelled: [],
});

export const RENTAL_LIMITS = Object.freeze({
  MAX_WINDOW_MS: 24 * 60 * 60 * 1000,
  MIN_REFERENCE_LENGTH: 4,
  MAX_REFERENCE_LENGTH: 400,
  PROMO_REQUIRED_COMPLETED: 5,
  DEFAULT_TZ: "America/Caracas",
});

export const ALERT_KIND = Object.freeze({
  EXPIRING_SOON: "expiring_soon",
  EXPIRED_OVERDUE: "expired_overdue",
});
