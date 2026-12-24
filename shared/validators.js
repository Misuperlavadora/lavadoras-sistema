import { RENTAL_LIMITS } from "./constants.js";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^\+?[0-9]{7,15}$/;

export function isValidEmail(email) {
  return typeof email === "string" && EMAIL_RE.test(email.trim());
}

export function isValidPhone(phone) {
  return typeof phone === "string" && PHONE_RE.test(phone.trim());
}

export function isValidCoordinates(gps) {
  if (gps == null) return true; // GPS opcional
  const { lat, lng, accuracy_m } = gps;
  const latOk = typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90;
  const lngOk = typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180;
  const accOk =
    accuracy_m == null ||
    (typeof accuracy_m === "number" && Number.isFinite(accuracy_m) && accuracy_m >= 0);
  return latOk && lngOk && accOk;
}

export function validateRentalWindow(receiverIso, pickupIso) {
  const startMs = Date.parse(receiverIso);
  const endMs = Date.parse(pickupIso);

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { valid: false, reason: "Fechas de recepción o retiro inválidas." };
  }
  if (endMs <= startMs) {
    return { valid: false, reason: "La hora de retiro debe ser posterior a la hora receptora." };
  }
  const durationMs = endMs - startMs;
  if (durationMs > RENTAL_LIMITS.MAX_WINDOW_MS) {
    return { valid: false, reason: "La ventana de renta no puede superar las 24 horas." };
  }
  return { valid: true, durationMs };
}

export function validateOrderPayload(payload) {
  if (!payload || typeof payload !== "object") {
    return { valid: false, reason: "Payload inválido." };
  }

  const ref = typeof payload.location_reference === "string" ? payload.location_reference.trim() : "";
  if (
    ref.length < RENTAL_LIMITS.MIN_REFERENCE_LENGTH ||
    ref.length > RENTAL_LIMITS.MAX_REFERENCE_LENGTH
  ) {
    return { valid: false, reason: "El punto de referencia es obligatorio (4 a 400 caracteres)." };
  }

  const windowCheck = validateRentalWindow(payload.receiver_at, payload.pickup_at);
  if (!windowCheck.valid) return windowCheck;

  if (!isValidCoordinates(payload.gps)) {
    return { valid: false, reason: "Coordenadas GPS fuera de rango." };
  }

  return { valid: true, reference: ref, durationMs: windowCheck.durationMs };
}
