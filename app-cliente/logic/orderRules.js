import { ALERT_KIND, ORDER_STATUS, ORDER_STATUS_LABELS, RENTAL_LIMITS } from "../../shared/constants.js";
import { isValidEmail, isValidPhone, validateOrderPayload } from "../../shared/validators.js";

const RENTAL_DURATION_MS = RENTAL_LIMITS?.MAX_WINDOW_MS ?? 24 * 60 * 60 * 1000;

export function validateRegisterInput({ full_name, email, phone, password }) {
  if (!full_name || full_name.trim().length < 2) {
    return { valid: false, reason: "Ingresa tu nombre completo." };
  }
  if (!isValidEmail(email)) {
    return { valid: false, reason: "El correo electrónico es obligatorio y debe ser válido." };
  }
  if (!isValidPhone(phone)) {
    return { valid: false, reason: "Ingresa un teléfono válido (7 a 15 dígitos)." };
  }
  if (!password || password.length < 8) {
    return { valid: false, reason: "La contraseña debe tener al menos 8 caracteres." };
  }
  return { valid: true };
}

export function validateClientOrderForm(formValues, gps) {
  const receiverMs = Date.parse(formValues.receiver_at);
  if (Number.isNaN(receiverMs)) {
    return { valid: false, reason: "Completa la hora en la que se recibe el servicio." };
  }

  const receiverIso = new Date(receiverMs).toISOString();
  const pickupIso = new Date(receiverMs + RENTAL_DURATION_MS).toISOString();

  const check = validateOrderPayload({
    receiver_at: receiverIso,
    pickup_at: pickupIso,
    location_reference: formValues.location_reference,
    gps,
  });

  if (!check.valid) return check;

  return {
    valid: true,
    payload: {
      receiver_at: receiverIso,
      pickup_at: pickupIso,
      zone_label: (formValues.zone_label || "sin_zona").trim(),
      client_on_site: Boolean(formValues.client_on_site),
      location_reference: check.reference,
      gps_lat: gps?.lat ?? null,
      gps_lng: gps?.lng ?? null,
      gps_accuracy: gps?.accuracy ?? null,
    },
  };
}

export function formatWindowSummary(receiverLocal) {
  const start = Date.parse(receiverLocal);
  if (Number.isNaN(start)) {
    return {
      text: "Selecciona la hora de recepción; el retiro se calcula automáticamente a las 24h.",
      isError: false,
    };
  }
  const pickupFormatted = new Date(start + RENTAL_DURATION_MS).toLocaleString("es-VE");
  return {
    text: `Retiro automático en 24h: ${pickupFormatted}.`,
    isError: false,
  };
}

export function describePromo(promo) {
  const required = Math.max(1, Number(promo?.required ?? 5));
  const rawCompleted = Math.max(0, Number(promo?.completedInCycle ?? 0));
  const cappedCompleted = Math.min(rawCompleted, required);
  const remaining = Math.max(0, required - cappedCompleted);

  if (!promo?.enabled) {
    return {
      text: `Promo 5+1 desactivada (${cappedCompleted}/${required} completados)`,
      tone: "info",
    };
  }
  if (promo?.nextIsFree || rawCompleted >= required) {
    return {
      text: `¡Tu próximo encargo es GRATIS (promo 5+1 activa, ${cappedCompleted}/${required})!`,
      tone: "promo",
    };
  }
  return {
    text: `Promo 5+1 activa: faltan ${remaining} encargo(s) completado(s) (${cappedCompleted}/${required})`,
    tone: "ok",
  };
}

export function evaluateOrderExpiration(order, nowMs = Date.now(), warningMinutes = 60) {
  const isClosed =
    order.status === ORDER_STATUS.COMPLETED || order.status === ORDER_STATUS.CANCELLED;
  if (isClosed) {
    return { expired: false, expiringSoon: false, label: null };
  }

  const pickupMs = Date.parse(order.pickup_at);
  if (Number.isNaN(pickupMs)) return { expired: false, expiringSoon: false, label: null };

  if (nowMs > pickupMs) {
    const mins = Math.floor((nowMs - pickupMs) / 60000);
    return {
      expired: true,
      expiringSoon: false,
      label: `Expirada hace ${mins} min — se requiere retiro/recordatorio`,
    };
  }

  const warningMs = warningMinutes * 60000;
  if (pickupMs - nowMs <= warningMs) {
    const minsLeft = Math.max(1, Math.ceil((pickupMs - nowMs) / 60000));
    return {
      expired: false,
      expiringSoon: true,
      label: `Por expirar en ${minsLeft} min`,
    };
  }

  return { expired: false, expiringSoon: false, label: null };
}

export function getStatusLabel(status) {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export function isOverdueAlert(alert) {
  return alert?.kind === ALERT_KIND.EXPIRED_OVERDUE;
}

export function upsertOrderInList(orders, incoming) {
  const map = new Map(orders.map((o) => [o.id, o]));
  const existing = map.get(incoming.id);
  const merged = {
    ...existing,
    ...incoming,
    created_at: incoming.created_at || existing?.created_at || new Date().toISOString(),
  };
  map.set(merged.id, merged);
  return Array.from(map.values()).sort(
    (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0),
  );
}
