import {
  acknowledgeAdminAlert,
  deleteClosedOrders,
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
import {
  enableAdminPushSubscription,
  getAdminPushState,
} from "../data/pushApi.js";
import { fetchPromoSettings, updatePromoEnabled } from "../data/promoApi.js";
import { ADMIN_CONFIG } from "../config.js";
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
  btnRefresh: document.getElementById("btn-refresh-orders"),
  btnClearClosed: document.getElementById("btn-clear-closed-orders"),
  btnEnablePush: document.getElementById("btn-enable-push"),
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
let hydratingPromise = null;
let lastHydratedUserId = null;

async function syncPushButtonState() {
  if (!refs.btnEnablePush) return;
  try {
    const state = await getAdminPushState();
    if (!state.supported) {
      refs.btnEnablePush.disabled = true;
      refs.btnEnablePush.textContent = "Push no soportado";
      return;
    }
    refs.btnEnablePush.disabled = false;
    refs.btnEnablePush.textContent = state.subscribed ? "Push activo" : "Activar push";
  } catch (_) {
    refs.btnEnablePush.disabled = false;
    refs.btnEnablePush.textContent = "Activar push";
  }
}

function clearAdminWorkspace(realtimeLabel = "Desconectado") {
  unsubscribeRealtime?.();
  unsubscribeRealtime = null;
  lastHydratedUserId = null;

  adminState.session = null;
  adminState.profile = null;
  adminState.orders = [];
  adminState.alerts = [];
  adminState.promo = null;

  refs.kpisRow.replaceChildren();
  refs.zonesContainer.replaceChildren();
  refs.alerts.replaceChildren();
  refs.togglePromo.checked = false;
  refs.promoStatusText.textContent = "Sin sesión administrativa.";
  if (refs.btnEnablePush) {
    refs.btnEnablePush.disabled = true;
    refs.btnEnablePush.textContent = "Activar push";
  }
  renderRealtimeBadge(refs.realtimeStatus, realtimeLabel);
  renderAdminAuthGate(refs, adminState);
}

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

async function refreshAdminOrders({ showFeedback = false } = {}) {
  if (!adminState.session?.user || adminState.profile?.role !== "admin") return;

  if (refs.btnRefresh) {
    refs.btnRefresh.disabled = true;
    refs.btnRefresh.textContent = "Actualizando...";
  }

  try {
    const [orders, alerts, promo] = await Promise.all([
      fetchAllOrdersWithClients(),
      fetchOpenAdminAlerts(),
      fetchPromoSettings().catch(() => adminState.promo),
    ]);

    adminState.orders = orders;
    adminState.alerts = alerts;
    if (promo) adminState.promo = promo;

    renderAll();
    await syncPushButtonState();
    if (showFeedback) {
      renderAdminFeedback(refs.feedback, "Órdenes actualizadas.");
    }
  } catch (err) {
    renderAdminFeedback(
      refs.feedback,
      err?.message || "No se pudieron actualizar las órdenes.",
      true,
    );
  } finally {
    if (refs.btnRefresh) {
      refs.btnRefresh.disabled = false;
      refs.btnRefresh.textContent = "Actualizar";
    }
  }
}

async function handleStatusChange(orderId, nextStatus) {
  renderAdminFeedback(refs.feedback, "");
  try {
    const updated = await updateOrderStatus(orderId, nextStatus);
    adminState.orders = upsertAdminOrder(adminState.orders, updated);
    renderAll();
    renderAdminFeedback(refs.feedback, `Estado actualizado para #${orderId.slice(0, 8)}.`);
  } catch (err) {
    renderAdminFeedback(refs.feedback, err?.message || "No se pudo actualizar el estado.", true);
    renderAll();
  }
}

async function handleAckAlert(alertId) {
  try {
    await acknowledgeAdminAlert(alertId);
    adminState.alerts = adminState.alerts.filter((a) => a.id !== alertId);
    renderAdminAlerts(refs.alerts, adminState.alerts, handleAckAlert);
  } catch (err) {
    renderAdminFeedback(refs.feedback, err?.message || "No se pudo marcar la alerta.", true);
  }
}

async function hydrateAdmin(session, { force = false } = {}) {
  const userId = session?.user?.id;
  if (!userId) {
    clearAdminWorkspace("Desconectado");
    return;
  }

  if (!force && hydratingPromise) {
    return hydratingPromise;
  }

  if (!force && lastHydratedUserId === userId && adminState.profile?.role === "admin") {
    return;
  }

  hydratingPromise = (async () => {
    try {
      renderRealtimeBadge(refs.realtimeStatus, "Verificando...");
      const profile = await verifyAdminRole(userId);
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
      lastHydratedUserId = userId;
      renderAll();
      await syncPushButtonState();

      unsubscribeRealtime?.();
      unsubscribeRealtime = subscribeAdminRealtime({
        onStatus: (status) => renderRealtimeBadge(refs.realtimeStatus, status),
        onOrderChange: (payload) => {
          if (payload.eventType === "DELETE" && payload.old?.id) {
            adminState.orders = adminState.orders.filter((o) => o.id !== payload.old.id);
            renderAll();
            return;
          }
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
      clearAdminWorkspace("Sin acceso");
      renderAdminFeedback(
        refs.feedback,
        err?.message || "Acceso denegado: esta cuenta no tiene rol administrador.",
        true,
      );
      try {
        await logoutAdmin();
      } catch {
        // Ignorar error secundario al limpiar sesión no autorizada
      }
    } finally {
      hydratingPromise = null;
    }
  })();

  return hydratingPromise;
}

function bindAdminEvents() {
  refs.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    renderAdminFeedback(refs.feedback, "");
    const submitBtn = refs.loginForm.querySelector('button[type="submit"]');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Ingresando...";
    }
    try {
      await loginAdmin(refs.loginForm.email.value, refs.loginForm.password.value);
    } catch (err) {
      renderAdminFeedback(refs.feedback, err?.message || "Error al iniciar sesión.", true);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Ingresar al panel";
      }
    }
  });

  refs.btnLogout.addEventListener("click", async () => {
    clearAdminWorkspace("Desconectado");
    renderAdminFeedback(refs.feedback, "");
    try {
      await logoutAdmin();
    } catch (err) {
      renderAdminFeedback(refs.feedback, err?.message || "No se pudo cerrar sesión.", true);
    }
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
      renderAdminFeedback(refs.feedback, err?.message || "No se pudo actualizar la promo.", true);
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

  refs.btnRefresh?.addEventListener("click", async () => {
    renderAdminFeedback(refs.feedback, "");
    await refreshAdminOrders({ showFeedback: true });
  });

  refs.btnClearClosed?.addEventListener("click", async () => {
    const closedCount = adminState.orders.filter(
      (o) => o.status === "completed" || o.status === "cancelled",
    ).length;

    if (closedCount === 0) {
      renderAdminFeedback(refs.feedback, "No hay pedidos completados ni cancelados para limpiar.");
      return;
    }

    const ok = window.confirm(
      `¿Eliminar ${closedCount} pedido(s) completado(s) o cancelado(s)? Esta acción no se puede deshacer.`,
    );
    if (!ok) return;

    refs.btnClearClosed.disabled = true;
    try {
      const removed = await deleteClosedOrders();
      adminState.orders = adminState.orders.filter(
        (o) => o.status !== "completed" && o.status !== "cancelled",
      );
      adminState.alerts = await fetchOpenAdminAlerts().catch(() => adminState.alerts);
      renderAll();
      renderAdminFeedback(refs.feedback, `Se eliminaron ${removed} pedido(s) cerrados.`);
    } catch (err) {
      renderAdminFeedback(
        refs.feedback,
        err?.message || "No se pudieron limpiar los pedidos cerrados.",
        true,
      );
    } finally {
      refs.btnClearClosed.disabled = false;
    }
  });

  refs.btnEnablePush?.addEventListener("click", async () => {
    if (!adminState.session?.user || adminState.profile?.role !== "admin") return;
    refs.btnEnablePush.disabled = true;
    refs.btnEnablePush.textContent = "Activando...";
    try {
      await enableAdminPushSubscription(ADMIN_CONFIG.VAPID_PUBLIC_KEY);
      renderAdminFeedback(refs.feedback, "Notificaciones push activadas para este dispositivo.");
    } catch (err) {
      renderAdminFeedback(refs.feedback, err?.message || "No se pudo activar el push.", true);
    } finally {
      await syncPushButtonState();
    }
  });
}

bindAdminEvents();
clearAdminWorkspace("Desconectado");

subscribeAdminAuth(async (session) => {
  if (session) {
    await hydrateAdmin(session);
  } else {
    clearAdminWorkspace("Desconectado");
  }
});

getAdminSession()
  .then(async (session) => {
    if (session) {
      await hydrateAdmin(session);
    }
  })
  .catch(() => {
    clearAdminWorkspace("Desconectado");
  });
