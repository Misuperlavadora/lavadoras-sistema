import { describePromo, evaluateOrderExpiration, getStatusLabel, isOverdueAlert } from "../logic/orderRules.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function renderFeedback(container, message, isError = false) {
  if (!message) {
    container.hidden = true;
    container.textContent = "";
    return;
  }
  container.hidden = false;
  container.textContent = message;
  container.classList.toggle("feedback--error", isError);
}
export function renderSessionHeader(state, refs) {
  const loggedIn = Boolean(state.session?.user);
  refs.authSection.hidden = loggedIn;
  refs.clientApp.hidden = !loggedIn;
  refs.sessionBar.hidden = !loggedIn;
  refs.bottomNav.hidden = !loggedIn;

  if (loggedIn) {
    const label = state.profile?.full_name || state.session.user.email;
    refs.sessionUserLabel.textContent = label;
  } else {
    refs.sessionUserLabel.textContent = "";
  }
}


export function renderPromoBadge(badgeEl, promo) {
  const info = describePromo(promo);
  badgeEl.textContent = info.text;
  badgeEl.className = `badge badge--${info.tone}`;
}

export function renderGpsStatus(refs, gps, errorText = "") {
  if (errorText) {
    refs.gpsStatus.textContent = errorText;
    refs.gpsStatus.className = "helper-text helper-text--error";
    refs.btnClearGps.hidden = !gps;
    return;
  }
  if (!gps) {
    refs.gpsStatus.textContent = "No capturada aún (puedes usar solo punto de referencia).";
    refs.gpsStatus.className = "helper-text";
    refs.btnClearGps.hidden = true;
    return;
  }
  refs.gpsStatus.textContent = `GPS: ${gps.lat}, ${gps.lng} (±${gps.accuracy_m}m)`;
  refs.gpsStatus.className = "helper-text";
  refs.btnClearGps.hidden = false;
}

export function renderRealtimeIndicator(indicatorEl, status) {
  const isLive = status === "SUBSCRIBED";
  indicatorEl.textContent = isLive ? "En vivo" : status;
  indicatorEl.classList.toggle("is-live", isLive);
}

export function renderAlertsBanner(container, alerts, onAcknowledge) {
  container.replaceChildren();
  for (const alert of alerts) {
    const card = el(
      "div",
      isOverdueAlert(alert) ? "alert-card" : "alert-card alert-card--soon",
    );
    const msg = el("span", null, alert.message);
    const btn = el("button", "btn btn--ghost btn--sm", "Entendido");
    btn.type = "button";
    btn.addEventListener("click", () => onAcknowledge(alert.id));
    card.append(msg, btn);
    container.appendChild(card);
  }
}

export function renderOrdersList(container, orders, warningMinutes) {
  container.replaceChildren();
  if (!orders.length) {
    container.appendChild(el("p", "helper-text", "Aún no tienes encargos registrados."));
    return;
  }

  const nowMs = Date.now();
  for (const order of orders) {
    const item = el("article", "order-item");
    const top = el("div", "order-item__top");

    const title = el("strong", null, `Encargo #${order.id.slice(0, 8)}`);
    const statusBadge = el("span", "badge badge--info", getStatusLabel(order.status));
    top.append(title, statusBadge);

    if (order.is_promo_free) {
      top.appendChild(el("span", "badge badge--promo", "GRATIS 5+1"));
    }

    const exp = evaluateOrderExpiration(order, nowMs, warningMinutes);
    if (exp.label) {
      top.appendChild(
        el("span", exp.expired ? "badge badge--promo" : "badge badge--ok", exp.label),
      );
    }

    const meta = el("div", "order-item__meta");
    meta.append(
      el("span", null, `Zona: ${order.zone_label} — Ref: ${order.location_reference}`),
      el("span", null, `Recepción: ${new Date(order.receiver_at).toLocaleString("es-VE")}`),
      el("span", null, `Retiro máx: ${new Date(order.pickup_at).toLocaleString("es-VE")}`),
    );

    item.append(top, meta);
    container.appendChild(item);
  }
}
