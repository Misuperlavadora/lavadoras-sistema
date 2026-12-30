const STATUS_LABELS = {
  queued: "En cola",
  awaiting_agreed_date: "Esperando fecha acordada",
  en_route: "En camino",
  active_rental: "Activo (24h)",
  pending_confirmation: "Pendiente confirmación",
  confirmed: "Confirmado",
  en_route_delivery: "En camino (entrega)",
  delivered_active: "Entregado / Activo (24h)",
  en_route_pickup: "En camino (retiro)",
  completed: "Completado",
  cancelled: "Cancelado",
};

const STATUS_BADGE_CLASS = {
  queued: "badge--info",
  awaiting_agreed_date: "badge--info",
  en_route: "badge--promo",
  active_rental: "badge--ok",
  pending_confirmation: "badge--info",
  confirmed: "badge--info",
  en_route_delivery: "badge--promo",
  delivered_active: "badge--ok",
  en_route_pickup: "badge--promo",
  completed: "badge--ok",
  cancelled: "badge--info",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderFeedback(el, message, isError = false) {
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("feedback--error");
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.classList.toggle("feedback--error", Boolean(isError));
}

export function renderSessionHeader(state, refs) {
  const isLoggedIn = Boolean(state.session?.user);
  refs.authSection.hidden = isLoggedIn;
  refs.clientApp.hidden = !isLoggedIn;
  refs.bottomNav.hidden = !isLoggedIn;
  refs.sessionBar.hidden = !isLoggedIn;

  if (isLoggedIn) {
    const label =
      state.profile?.full_name ||
      state.session.user.email ||
      "Cliente";
    refs.sessionUserLabel.textContent = label;
  } else {
    refs.sessionUserLabel.textContent = "";
  }
}

export function renderPromoBadge(el, promo) {
  if (!el) return;

  if (!promo?.enabled) {
    el.hidden = true;
    el.textContent = "";
    el.className = "badge badge--info";
    return;
  }

  const completed = Number(promo.completed ?? promo.completedInCycle ?? 0);
  const required = Number(promo.required ?? 5);
  const nextFree = Boolean(promo.nextIsFree);

  el.hidden = false;
  el.className = nextFree ? "badge badge--ok" : "badge badge--promo";
  el.textContent = nextFree
    ? `Promo 5+1 activa: ¡este 6to servicio es gratis! (${completed}/${required} completados)`
    : `Promo 5+1 pide ${required} servicios y el 6to sera gratis (${completed}/${required} completados)`;
}

export function renderGpsStatus(refs, gps, errorMsg = "") {
  if (errorMsg) {
    refs.gpsStatus.textContent = errorMsg;
    refs.gpsStatus.classList.add("helper-text--error");
    refs.btnClearGps.hidden = !gps;
    return;
  }
  refs.gpsStatus.classList.remove("helper-text--error");
  if (!gps) {
    refs.gpsStatus.textContent = "No capturada aún.";
    refs.btnClearGps.hidden = true;
    return;
  }
  const acc = gps.accuracy ? ` (±${Math.round(gps.accuracy)}m)` : "";
  refs.gpsStatus.textContent = `GPS: ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}${acc}`;
  refs.btnClearGps.hidden = false;
}

export function renderRealtimeIndicator(el, status) {
  if (!el) return;
  const isLive = status === "SUBSCRIBED";
  el.textContent = isLive ? "En vivo" : status || "Conectando...";
  el.classList.toggle("status-dot--live", isLive);
  el.classList.toggle("is-live", isLive);
}

export function renderOrdersList(el, orders, warningMinutes = 60, onTogglePowerOutage) {
  if (!el) return;
  if (!orders?.length) {
    el.innerHTML = `<p class="helper-text">Aún no tienes encargos registrados.</p>`;
    return;
  }

  const now = Date.now();
  el.innerHTML = orders
    .map((order) => {
      const isClosed = order.status === "completed" || order.status === "cancelled";
      const hasOutage = Boolean(order.power_outage);
      const extendedByOutage = Boolean(order.outage_extension_applied);
      const statusLabel = STATUS_LABELS[order.status] || order.status;
      const badgeClass = STATUS_BADGE_CLASS[order.status] || "badge--info";
      const pickupMs = order.pickup_at ? new Date(order.pickup_at).getTime() : 0;
      const minutesLeft = pickupMs ? Math.round((pickupMs - now) / 60000) : null;

      let countdownNote = "";
      if (!isClosed && minutesLeft !== null) {
        if (minutesLeft <= 0) {
          countdownNote = `<div class="helper-text helper-text--error">Ventana de retiro vencida (${Math.abs(minutesLeft)} min).</div>`;
        } else if (minutesLeft <= warningMinutes) {
          countdownNote = `<div class="helper-text helper-text--error">Retiro próximo en ${minutesLeft} min.</div>`;
        }
      }

      const outageNote = hasOutage
        ? `<div class="helper-text">Reportaste corte de luz${
            order.power_outage_at
              ? ` desde ${escapeHtml(new Date(order.power_outage_at).toLocaleTimeString("es-VE"))}`
              : ""
          }${extendedByOutage ? " · Retiro extendido +5h." : "."}</div>`
        : extendedByOutage
          ? `<div class="helper-text">Retiro extendido +5h por corte de luz previo.</div>`
          : "";

      const gpsLink =
        order.gps_lat != null && order.gps_lng != null
          ? `<a href="https://maps.google.com/?q=${order.gps_lat},${order.gps_lng}" target="_blank" rel="noopener noreferrer">Ver GPS</a>`
          : "Sin GPS";

      const outageBadge = hasOutage
        ? `<span class="badge badge--outage">Sin luz</span>`
        : "";

      const outageActions = isClosed
        ? ""
        : `
          <div class="order-item__actions">
            <button
              type="button"
              class="btn ${hasOutage ? "btn--secondary" : "btn--ghost"} btn--sm"
              data-outage-id="${escapeHtml(order.id)}"
              data-outage-next="${hasOutage ? "false" : "true"}"
            >
              ${hasOutage ? "Volvió la luz" : "Marcar que se me fue la luz"}
            </button>
          </div>
        `;

      return `
        <article class="order-item">
          <div class="order-item__top">
            <strong>#${escapeHtml(String(order.id).slice(0, 8))} · ${escapeHtml(order.zone_label || "")}</strong>
            <div class="order-item__badges">
              ${outageBadge}
              <span class="badge ${badgeClass}">${escapeHtml(statusLabel)}</span>
            </div>
          </div>
          <div class="order-item__meta">
            <span>Recepción: ${escapeHtml(new Date(order.receiver_at).toLocaleString("es-VE"))}</span>
            <span>Retiro: ${escapeHtml(new Date(order.pickup_at).toLocaleString("es-VE"))}</span>
            <span>Referencia: ${escapeHtml(order.location_reference || "")}</span>
            <span>Ubicación: ${gpsLink}</span>
          </div>
          ${outageNote}
          ${countdownNote}
          ${outageActions}
        </article>
      `;
    })
    .join("");

  el.querySelectorAll("[data-outage-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-outage-id");
      const nextValue = btn.getAttribute("data-outage-next") === "true";
      if (id && typeof onTogglePowerOutage === "function") {
        onTogglePowerOutage(id, nextValue);
      }
    });
  });
}

export function renderAlertsBanner(el, alerts, onAcknowledge) {
  if (!el) return;
  if (!alerts?.length) {
    el.innerHTML = "";
    return;
  }

  el.innerHTML = alerts
    .map((alert) => {
      const isSoon = alert.alert_type === "warning_60m";
      return `
        <div class="alert-card ${isSoon ? "alert-card--soon" : ""}">
          <span>${escapeHtml(alert.message || "Aviso de encargo")}</span>
          <button type="button" class="btn btn--ghost btn--sm" data-ack-id="${escapeHtml(alert.id)}">
            Entendido
          </button>
        </div>
      `;
    })
    .join("");

  el.querySelectorAll("[data-ack-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-ack-id");
      if (id && typeof onAcknowledge === "function") {
        onAcknowledge(id);
      }
    });
  });
}
