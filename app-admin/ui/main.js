import {
  acknowledgeAdminAlert,
  fetchAllOrdersWithClients,
  fetchOpenAdminAlerts,
  getAdminSession,
  loginAdmin,
  logoutAdmin,
  subscribeAdminAuth,
  subscribeAdminRealtime,
  updateOrderStatus,
  verifyAdminRole,
} from "../data/adminOrdersApi.js";
import { fetchPromoSettings, updatePromoEnabled } from "../data/promoApi.js";
import { extractUniqueZones, filterOrders, upsertAdminOrder } from "../logic/zoneGrouping.js";
import {
  renderAdminAlerts,
  renderAdminAuthGate,
  renderAdminFeedback,
  renderKpis,
  renderPromoControl,
  renderRealtimeBadge,
  renderZoneFilterOptions,
  renderZoneGroups,
} from "./renderDashboard.js";

const refs = {
  authSection: document.getElementById("admin-auth-section"),
  dashboard: document.getElementById("admin-dashboard"),
  sessionBar: document.getElementById("admin-session-bar"),
  userLabel: document.getElementById("admin-user-label"),
  realtimeStatus: document.getElementById("admin-realtime-status"),
  btnLogout: document.getElementById("btn-admin-logout"),
  loginForm: document.getElementById("admin-login-form"),
  feedback: document.getElementById("admin-feedback"),
  alerts: document.getElementById("admin-alerts"),
  togglePromo: document.getElementById("toggle-promo"),
  promoStatusText: document.getElementById("promo-status-text"),
  filterZone: document.getElementById("filter-zone"),
  filterStatus: document.getElementById("filter-status"),
  kpisRow: document.getElementById("kpis-row"),
  zonesContainer: document.getElementById("zones-container"),
};

const adminState = {
  session: null,
  profile: null,
  orders: [],
  alerts: [],
  promo: null,
  filters: { zone: "__all__", status: "__all__" },
};

let unsubscribeRealtime = null;

function renderAll() {
  renderAdminAuthGate(refs, adminState);
  if (!adminState.profile || adminState.profile.role !== "admin") return;

  renderPromoControl(refs, adminState.promo);
  renderKpis(refs.kpisRow, adminState.orders);
  renderZoneFilterOptions(
    refs.filterZone,
    extractUniqueZones(adminState.orders),
    adminState.filters.zone,
  );
  const filtered = filterOrders(adminState.orders, adminState.filters);
  renderZoneGroups(refs.zonesContainer, filtered, handleStatusChange);
  renderAdminAlerts(refs.alerts, adminState.alerts, handleAckAlert);
}

async function handleStatusChange(orderId, nextStatus) {
  renderAdminFeedback(refs.feedback, "");
  try {
    const updated = await updateOrderStatus(orderId, nextStatus);
    adminState.orders = upsertAdminOrder(adminState.orders, updated);
    renderAll();
    renderAdminFeedback(refs.feedback, `Estado actualizado para #${orderId.slice(0, 8)}.`);
  } catch (err) {
    renderAdminFeedback(refs.feedback, err.message, true);
    renderAll();
  }
}

async function handleAckAlert(alertId) {
  await acknowledgeAdminAlert(alertId);
  adminState.alerts = adminState.alerts.filter((a) => a.id !== alertId);
  renderAdminAlerts(refs.alerts, adminState.alerts, handleAckAlert);
}

async function hydrateAdmin(session) {
  try {
    const profile = await verifyAdminRole(session.user.id);
    const [orders, alerts, promo] = await Promise.all([
      fetchAllOrdersWithClients(),
      fetchOpenAdminAlerts(),
      fetchPromoSettings(),
    ]);

    adminState.session = session;
    adminState.profile = profile;
    adminState.orders = orders;
    adminState.alerts = alerts;
    adminState.promo = promo;
    renderAll();

    unsubscribeRealtime?.();
    unsubscribeRealtime = subscribeAdminRealtime({
      onStatus: (status) => renderRealtimeBadge(refs.realtimeStatus, status),
      onOrderChange: (payload) => {
        if (!payload.new) return;
        adminState.orders = upsertAdminOrder(adminState.orders, payload.new);
        renderAll();
      },
      onAlertInsert: (newAlert) => {
        if (!newAlert) return;
        if (adminState.alerts.some((a) => a.id === newAlert.id)) return;
        adminState.alerts = [newAlert, ...adminState.alerts];
        renderAdminAlerts(refs.alerts, adminState.alerts, handleAckAlert);
      },
    });
  } catch (err) {
    renderAdminFeedback(refs.feedback, err.message, true);
    await logoutAdmin();
  }
}

function bindAdminEvents() {
  refs.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    renderAdminFeedback(refs.feedback, "");
    try {
      await loginAdmin(refs.loginForm.email.value, refs.loginForm.password.value);
    } catch (err) {
      renderAdminFeedback(refs.feedback, err.message, true);
    }
  });

  refs.btnLogout.addEventListener("click", async () => {
    unsubscribeRealtime?.();
    unsubscribeRealtime = null;
    await logoutAdmin();
    adminState.session = null;
    adminState.profile = null;
    renderAdminAuthGate(refs, adminState);
  });

  refs.togglePromo.addEventListener("change", async () => {
    if (!adminState.session?.user) return;
    const desired = refs.togglePromo.checked;
    try {
      adminState.promo = await updatePromoEnabled(desired, adminState.session.user.id);
      renderPromoControl(refs, adminState.promo);
      renderAdminFeedback(
        refs.feedback,
        desired ? "Promoción 5+1 activada." : "Promoción 5+1 desactivada.",
      );
    } catch (err) {
      refs.togglePromo.checked = !desired;
      renderAdminFeedback(refs.feedback, err.message, true);
    }
  });

  refs.filterZone.addEventListener("change", () => {
    adminState.filters.zone = refs.filterZone.value;
    renderAll();
  });

  refs.filterStatus.addEventListener("change", () => {
    adminState.filters.status = refs.filterStatus.value;
    renderAll();
  });
}

bindAdminEvents();

subscribeAdminAuth(async (session) => {
  if (session) {
    await hydrateAdmin(session);
  } else {
    unsubscribeRealtime?.();
    adminState.session = null;
    adminState.profile = null;
    renderAdminAuthGate(refs, adminState);
  }
});

getAdminSession().then((session) => {
  if (session) hydrateAdmin(session);
});
