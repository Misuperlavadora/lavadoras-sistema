export function captureCurrentGps(timeoutMs = 10000, maximumAgeMs = 30000) {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Este dispositivo no soporta geolocalización."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const accuracyM = Math.round(pos.coords.accuracy ?? 0);
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy_m: accuracyM,
          accuracy: accuracyM,
        });
      },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED
            ? "Permiso de GPS denegado. Usa el punto de referencia obligatorio."
            : err.code === err.TIMEOUT
              ? "Se agotó el tiempo del GPS. Intenta de nuevo o usa el punto de referencia."
              : "No se pudo obtener el GPS. Usa el punto de referencia obligatorio.";
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: maximumAgeMs },
    );
  });
}
