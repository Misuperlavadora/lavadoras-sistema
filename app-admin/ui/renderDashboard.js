import { ORDER_STATUS, ORDER_STATUS_LABELS } from "../../shared/constants.js";
import { computeAdminKpis, getAllowedNextStatuses, groupOrdersByZone } from "../logic/zoneGrouping.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function renderAdminFeedback(container, message, isError = false) {
  if (!message) {
    container.hidden = true;
    container.textContent = "";
    container.classList.remove("feedback--error");
    return;
  }
  container.hidden = false;
  container.textContent = message;
  container.classList.toggle("feedback--error", Boolean(isError));
}

export function renderAdminAuthGate(refs, { session, profile }) {
  const authorized = Boolean(session?.user && profile?.role === "admin");
  refs.authSection.hidden = authorized;
  refs.dashboard.hidden = !authorized;
  refs.sessionBar.hidden = !authorized;

  if (authorized) {
    refs.userLabel.textContent = `${profile.full_name || "Admin"} (${profile.email || ""})`;
  } else {
    refs.userLabel.textContent = "";
  }
}

export function renderRealtimeBadge(indicatorEl, status) {
  const live = status === "SUBSCRIBED";
  const labelMap = {
    SUBSCRIBED: "En vivo",
    CHANNEL_ERROR: "Error canal",
    TIMED_OUT: "Tiempo agotado",
    CLOSED: "Cerrado",
  };
  indicatorEl.textContent = labelMap[status] || status || "Desconectado";
  indicatorEl.classList.toggle("is-live", live);
}

export function renderPromoControl(refs, settings) {
  const enabled = Boolean(settings?.promo_free_after_five_enabled);
  const reqCount = settings?.promo_required_completed ?? 5;
  refs.togglePromo.checked = enabled;
  refs.promoStatusText.textContent = enabled
    ? `ACTIVA: el 6.º encargo es gratis tras ${reqCount} completados (se reinicia al canjear).`
    : `DESACTIVADA: no se aplican canjes gratuitos (ciclo base ${reqCount}).`;
}

export function renderZoneFilterOptions(selectEl, zones, selectedZone) {
  const prev = selectedZone || "__all__";
  selectEl.replaceChildren();

  const allOpt = document.createElement("option");
  allOpt.value = "__all__";
  allOpt.textContent = "Todas las zonas";
  selectEl.appendChild(allOpt);

  for (const zone of zones) {
    const opt = document.createElement("option");
    opt.value = zone;
    opt.textContent = zone;
    selectEl.appendChild(opt);
  }
  selectEl.value = zones.includes(prev) ? prev : "__all__";
}

export function renderKpis(container, allOrders) {
  const k = computeAdminKpis(allOrders);
  container.replaceChildren();

  const cards = [
    ["Total encargos", k.total],
    ["En cola", k.queued],
    ["En camino", k.enRoute],
    ["Gratis 5+1", k.promoFree],
    ["Expiradas / Retiro", k.overdue],
  ];

  for (const [label, value] of cards) {
    const card = el("div", "kpi-card");
    card.append(el("div", "kpi-card__value", String(value)), el("div", "kpi-card__label", label));
    container.appendChild(card);
  }
}

export function renderAdminAlerts(container, alerts, onAck) {
  container.replaceChildren();
  for (const alert of alerts) {
    const card = el("div", "alert-card");
    const orderPrefix = String(alert.order_id ?? "").slice(0, 8);
    card.append(el("span", null, `Pedido ${orderPrefix}: ${alert.message || "Aviso"}`));
    const btn = el("button", "btn btn--ghost btn--sm", "Marcar atendida");
    btn.type = "button";
    btn.addEventListener("click", () => onAck(alert.id));
    card.appendChild(btn);
    container.appendChild(card);
  }
}

export function renderZoneGroups(container, filteredOrders, onStatusChange) {
  container.replaceChildren();
  const groups = groupOrdersByZone(filteredOrders);

  if (!groups.length) {
    container.appendChild(el("p", "helper-text", "No hay encargos que coincidan con el filtro."));
    return;
  }

  const nowMs = Date.now();

  for (const group of groups) {
    const card = el("section", "card zone-group");
    const head = el("div", "card__head");
    head.append(
      el("h3", null, group.zone),
      el("span", "badge badge--info", `${group.items.length} encargo(s)`),
    );
    card.appendChild(head);

    const wrap = el("div", "orders-table-wrap");
    const table = el("table", "orders-table");
    const thead = document.createElement("thead");
    const trHead = document.createElement("tr");
    for (const h of ["Cliente", "Ubicación / Ref.", "Ventana <= 24h", "Promo", "Estado", "Acción"]) {
      trHead.appendChild(el("th", null, h));
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    for (const order of group.items) {
      const isClosed =
        order.status === ORDER_STATUS.COMPLETED || order.status === ORDER_STATUS.CANCELLED;
      const isOverdue = !isClosed && nowMs > Date.parse(order.pickup_at);
      const hasOutage = Boolean(order.power_outage);

      const tr = document.createElement("tr");
      const classes = [];
      if (isOverdue) classes.push("row--overdue");
      if (hasOutage) classes.push("row--outage");
      if (classes.length) tr.className = classes.join(" ");

      // Cliente
      const tdClient = document.createElement("td");
      tdClient.append(
        el("strong", null, order.client?.full_name || "Cliente"),
        document.createElement("br"),
        el("span", "helper-text", `${order.client?.phone || ""} · ${order.client?.email || ""}`),
      );

      // Ubicación
      const tdLoc = document.createElement("td");
      tdLoc.append(el("div", null, order.location_reference || ""));
      if (order.gps_lat != null && order.gps_lng != null) {
        const link = document.createElement("a");
        link.href = `https://maps.google.com/?q=${order.gps_lat},${order.gps_lng}`;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = `GPS ${Number(order.gps_lat).toFixed(4)}, ${Number(order.gps_lng).toFixed(4)}`;
        tdLoc.append(
          link,
          el("span", "helper-text", ` · ${order.client_on_site ? "En sitio" : "No en sitio"}`),
        );
      } else {
        tdLoc.append(
          el("span", "helper-text", `Sin GPS · ${order.client_on_site ? "En sitio" : "No en sitio"}`),
        );
      }

      // Ventana
      const tdWin = document.createElement("td");
      tdWin.append(
        el("div", null, `In: ${new Date(order.receiver_at).toLocaleString("es-VE")}`),
        el("div", null, `Ret: ${new Date(order.pickup_at).toLocaleString("es-VE")}`),
      );
      if (isOverdue) {
        tdWin.appendChild(el("span", "badge badge--promo", "EXPIRADA"));
      }

      // Promo
      const tdPromo = document.createElement("td");
      const cycleCount = Number(order.promo_cycle_completed_count ?? 0);
      tdPromo.append(
        el(
          "span",
          order.is_promo_free ? "badge badge--promo" : "badge badge--ok",
          order.is_promo_free ? "GRATIS 5+1" : `Ciclo ${cycleCount}/5`,
        ),
      );

      // Estado actual + apagón
      const tdStatus = document.createElement("td");
      tdStatus.append(
        el("span", "badge badge--info", ORDER_STATUS_LABELS[order.status] ?? order.status),
      );
      if (hasOutage) {
        tdStatus.append(document.createElement("br"), el("span", "badge badge--outage", "SIN LUZ"));
        if (order.power_outage_at) {
          tdStatus.append(
            el(
              "div",
              "helper-text",
              `Desde ${new Date(order.power_outage_at).toLocaleTimeString("es-VE")}`,
            ),
          );
        }
      }

      // Selector de transición
      const tdAction = document.createElement("td");
      const select = document.createElement("select");
      for (const optInfo of getAllowedNextStatuses(order.status)) {
        const opt = document.createElement("option");
        opt.value = optInfo.value;
        opt.textContent = optInfo.label;
        opt.disabled = optInfo.disabled;
        if (optInfo.value === order.status) opt.selected = true;
        select.appendChild(opt);
      }
      select.disabled = isClosed;
      select.addEventListener("change", () => onStatusChange(order.id, select.value));
      tdAction.appendChild(select);

      tr.append(tdClient, tdLoc, tdWin, tdPromo, tdStatus, tdAction);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrap.appendChild(table);
    card.appendChild(wrap);
    container.appendChild(card);
  }
}
