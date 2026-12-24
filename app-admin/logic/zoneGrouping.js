import { ADMIN_ALLOWED_TRANSITIONS, ORDER_STATUS, ORDER_STATUS_LABELS } from "../../shared/constants.js";

export function normalizeZoneKey(order) {
  const rawZone = typeof order.zone_label === "string" ? order.zone_label.trim() : "";
  if (rawZone && rawZone.toLowerCase() !== "sin_zona") {
    return rawZone;
  }
  if (typeof order.gps_lat === "number" && typeof order.gps_lng === "number") {
    const latBucket = order.gps_lat.toFixed(2);
    const lngBucket = order.gps_lng.toFixed(2);
    return `GPS ${latBucket}, ${lngBucket}`;
  }
  return "Sin zona / Solo referencia";
}

export function filterOrders(orders, { zone = "__all__", status = "__all__" }) {
  return orders.filter((order) => {
    const matchStatus = status === "__all__" || order.status === status;
    const matchZone = zone === "__all__" || normalizeZoneKey(order) === zone;
    return matchStatus && matchZone;
  });
}

export function groupOrdersByZone(orders) {
  const groups = new Map();
  for (const order of orders) {
    const key = normalizeZoneKey(order);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(order);
  }
  return Array.from(groups.entries())
    .map(([zone, items]) => ({ zone, items }))
    .sort((a, b) => b.items.length - a.items.length || a.zone.localeCompare(b.zone));
}

export function extractUniqueZones(orders) {
  const set = new Set(orders.map(normalizeZoneKey));
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function getAllowedNextStatuses(currentStatus) {
  const allowed = ADMIN_ALLOWED_TRANSITIONS[currentStatus] ?? [];
  return [currentStatus, ...allowed].map((value) => ({
    value,
    label: ORDER_STATUS_LABELS[value] ?? value,
    disabled: value === currentStatus,
  }));
}

export function computeAdminKpis(orders, nowMs = Date.now()) {
  let queued = 0;
  let enRoute = 0;
  let promoFree = 0;
  let overdue = 0;

  for (const o of orders) {
    if (o.status === ORDER_STATUS.QUEUED) queued += 1;
    if (o.status === ORDER_STATUS.EN_ROUTE) enRoute += 1;
    if (o.is_promo_free) promoFree += 1;
    const isClosed = o.status === ORDER_STATUS.COMPLETED || o.status === ORDER_STATUS.CANCELLED;
    if (!isClosed && nowMs > Date.parse(o.pickup_at)) overdue += 1;
  }

  return {
    total: orders.length,
    queued,
    enRoute,
    promoFree,
    overdue,
  };
}

export function upsertAdminOrder(orders, incoming) {
  const existingMap = new Map(orders.map((o) => [o.id, o]));
  const previous = existingMap.get(incoming.id);
  const merged = {
    ...incoming,
    client: incoming.client ?? previous?.client ?? { full_name: "Cliente", email: "", phone: "" },
  };
  existingMap.set(incoming.id, merged);
  return Array.from(existingMap.values()).sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}
