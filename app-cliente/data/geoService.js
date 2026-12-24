export function captureCurrentGps(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Este dispositivo no soporta geolocalización."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy_m: Math.round(pos.coords.accuracy ?? 0),
        });
      },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED
            ? "Permiso de GPS denegado. Usa el punto de referencia obligatorio."
            : "No se pudo obtener el GPS. Usa el punto de referencia obligatorio.";
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}
