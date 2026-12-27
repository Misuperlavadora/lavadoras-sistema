import { ALERT_KIND, ORDER_STATUS, ORDER_STATUS_LABELS, RENTAL_LIMITS } from "../../shared/constants.js";
import { isValidEmail, isValidPhone, validateOrderPayload } from "../../shared/validators.js";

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
  const receiverIso = new Date(formValues.receiver_at).toISOString();
  const pickupIso = new Date(formValues.pickup_at).toISOString();

  if (Number.isNaN(Date.parse(formValues.receiver_at)) || Number.isNaN(Date.parse(formValues.pickup_at))) {
    return { valid: false, reason: "Completa la hora receptora y la hora de retiro." };
  }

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

export function formatWindowSummary(receiverLocal, pickupLocal) {
  const start = Date.parse(receiverLocal);
  const end = Date.parse(pickupLocal);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return { text: "Selecciona recepción y retiro para calcular la duración.", isError: false };
  }
  const diffMs = end - start;
  if (diffMs <= 0) {
    return { text: "La hora de retiro debe ser posterior a la receptora.", isError: true };
  }
  if (diffMs > RENTAL_LIMITS.MAX_WINDOW_MS) {
    return { text: "Excede el límite de 24 horas permitido.", isError: true };
  }
  const hours = (diffMs / (1000 * 60 * 60)).toFixed(1);
  return { text: `Duración solicitada: ${hours} h (dentro del límite de 24h).`, isError: false };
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
  map.set(incoming.id, incoming);
  return Array.from(map.values()).sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}
