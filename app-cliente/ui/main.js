import {
  acknowledgeAlert,
  createOrderViaEdgeFunction,
  fetchClientOrders,
  fetchOpenAlerts,
  fetchPromoStatus,
  setOrderPowerOutage,
  subscribeClientRealtime,
} from "../data/ordersApi.js";
import {
  fetchClientProfile,
  getCurrentSession,
  loginWithEmail,
  logoutClient,
  registerClient,
  subscribeAuthState,
} from "../data/authApi.js";
import { captureCurrentGps } from "../data/geoService.js";
import {
  formatWindowSummary,
  upsertOrderInList,
  validateClientOrderForm,
  validateRegisterInput,
} from "../logic/orderRules.js";
import {
  getSessionState,
  resetSessionState,
  setSessionState,
  subscribeState,
} from "../logic/sessionStore.js";
import {
  renderAlertsBanner,
  renderFeedback,
  renderGpsStatus,
  renderOrdersList,
  renderPromoBadge,
  renderRealtimeIndicator,
  renderSessionHeader,
} from "./renderOrders.js";

const ORDER_COOLDOWN_SECONDS = 30;
const SUBMIT_ORDER_DEFAULT_TEXT = "Solicitar lavadora";

const refs = {
  authSection: document.getElementById("auth-section"),
  authFormsSwap: document.getElementById("auth-forms-swap"),
  clientApp: document.getElementById("client-app"),
  viewNewOrder: document.getElementById("view-new-order"),
  viewMyOrders: document.getElementById("view-my-orders"),
  bottomNav: document.getElementById("bottom-nav"),
  navNewOrder: document.getElementById("nav-new-order"),
  navMyOrders: document.getElementById("nav-my-orders"),
  sessionBar: document.getElementById("session-bar"),
  sessionUserLabel: document.getElementById("session-user-label"),
  btnLogout: document.getElementById("btn-logout"),
  tabLogin: document.getElementById("tab-login"),
  tabRegister: document.getElementById("tab-register"),
  loginForm: document.getElementById("login-form"),
  registerForm: document.getElementById("register-form"),
  orderForm: document.getElementById("order-form"),
  btnSubmitOrder:
    document.getElementById("btn-submit-order") ||
    document.querySelector('#order-form button[type="submit"]'),
  windowSummary: document.getElementById("window-summary"),
  promoBadge: document.getElementById("promo-badge"),
  gpsStatus: document.getElementById("gps-status"),
  btnCaptureGps: document.getElementById("btn-capture-gps"),
  btnClearGps: document.getElementById("btn-clear-gps"),
  ordersList: document.getElementById("orders-list"),
  alertsBanner: document.getElementById("alerts-banner"),
  feedbackBanner: document.getElementById("feedback-banner"),
  realtimeIndicator: document.getElementById("realtime-indicator"),
};

let unsubscribeRealtime = null;
let registerCooldownTimer = null;
let orderCooldownTimer = null;
let isSubmittingOrder = false;

function resetOrderSubmitButton() {
  if (!refs.btnSubmitOrder) return;
  refs.btnSubmitOrder.disabled = false;
  refs.btnSubmitOrder.textContent = SUBMIT_ORDER_DEFAULT_TEXT;
}

function clearOrderCooldown() {
  clearInterval(orderCooldownTimer);
  orderCooldownTimer = null;
  resetOrderSubmitButton();
}

function startOrderCooldown(seconds = ORDER_COOLDOWN_SECONDS) {
  clearInterval(orderCooldownTimer);
  let remaining = seconds;

  const updateUi = () => {
    if (remaining <= 0) {
      clearOrderCooldown();
      return;
    }
    if (refs.btnSubmitOrder) {
      refs.btnSubmitOrder.disabled = true;
      refs.btnSubmitOrder.textContent = `Espera ${remaining}s para pedir de nuevo`;
    }
  };

  updateUi();
  orderCooldownTimer = setInterval(() => {
    remaining -= 1;
    updateUi();
  }, 1000);
}

function setAuthTab(mode) {
  const isLogin = mode === "login";
  refs.tabLogin.classList.toggle("is-active", isLogin);
  refs.tabRegister.classList.toggle("is-active", !isLogin);
  refs.tabLogin.setAttribute("aria-selected", String(isLogin));
  refs.tabRegister.setAttribute("aria-selected", String(!isLogin));

  refs.loginForm.hidden = !isLogin;
  refs.registerForm.hidden = isLogin;
  refs.authFormsSwap.classList.toggle("is-register-active", !isLogin);
  renderFeedback(refs.feedbackBanner, "");
}

function setActiveView(view) {
  const isNewOrder = view === "new-order";
  refs.viewNewOrder.hidden = !isNewOrder;
  refs.viewMyOrders.hidden = isNewOrder;
  refs.navNewOrder.classList.toggle("is-active", isNewOrder);
  refs.navMyOrders.classList.toggle("is-active", !isNewOrder);
}

async function handleTogglePowerOutage(orderId, nextValue) {
  renderFeedback(refs.feedbackBanner, "");
  try {
    const updated = await setOrderPowerOutage(orderId, nextValue);
    const nextOrders = upsertOrderInList(getSessionState().orders, updated);
    setSessionState({ orders: nextOrders });
    renderFeedback(
      refs.feedbackBanner,
      nextValue
        ? "Reportamos corte de luz al admin y extendimos el retiro en 5h."
        : "Marcamos que volvió la luz en tu encargo.",
      false,
    );
  } catch (err) {
    renderFeedback(
      refs.feedbackBanner,
      err?.message || "No se pudo actualizar el estado de energía.",
      true,
    );
  }
}

async function hydrateClientWorkspace(session) {
  const userId = session.user.id;
  const [profile, promo, orders, alerts] = await Promise.all([
    fetchClientProfile(userId).catch(() => null),
    fetchPromoStatus(userId).catch(() => getSessionState().promo),
    fetchClientOrders(userId).catch(() => []),
    fetchOpenAlerts(userId).catch(() => []),
  ]);

  setSessionState({ session, profile, promo, orders, alerts });

  if (profile?.default_zone && !refs.orderForm.zone_label.value) {
    refs.orderForm.zone_label.value = profile.default_zone;
  }
  if (profile?.default_reference && !refs.orderForm.location_reference.value) {
    refs.orderForm.location_reference.value = profile.default_reference;
  }

  setActiveView("new-order");

  unsubscribeRealtime?.();
  unsubscribeRealtime = subscribeClientRealtime(userId, {
    onStatus: (status) => setSessionState({ realtimeStatus: status }),
    onOrderChange: (payload) => {
      if (payload.new) {
        const nextOrders = upsertOrderInList(getSessionState().orders, payload.new);
        setSessionState({ orders: nextOrders });
      }
    },
    onAlertChange: (newAlert) => {
      if (!newAlert) return;
      const current = getSessionState().alerts;
      if (current.some((a) => a.id === newAlert.id)) return;
      setSessionState({ alerts: [newAlert, ...current] });
    },
  });
}

function parseRetrySeconds(errorMessage) {
  if (typeof errorMessage !== "string") return null;
  const match = errorMessage.match(/after\s+(\d+)\s*second/i);
  return match ? Number(match[1]) : null;
}

function resetRegisterButton(submitBtn) {
  if (!submitBtn) return;
  submitBtn.disabled = false;
  submitBtn.textContent = "Crear cuenta";
}

function startRegisterCooldown(seconds, submitBtn, showErrorMessage = false) {
  clearInterval(registerCooldownTimer);
  let remaining = seconds;

  const updateUi = () => {
    if (remaining <= 0) {
      clearInterval(registerCooldownTimer);
      registerCooldownTimer = null;
      resetRegisterButton(submitBtn);
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = `Reintentar en ${remaining}s`;
    }

    if (showErrorMessage) {
      renderFeedback(
        refs.feedbackBanner,
        `Ya hiciste un intento reciente. Espera ${remaining} segundo${remaining === 1 ? "" : "s"} antes de volver a intentarlo.`,
        true,
      );
    }
  };

  updateUi();
  registerCooldownTimer = setInterval(() => {
    remaining -= 1;
    updateUi();
  }, 1000);
}

function bindEvents() {
  refs.tabLogin.addEventListener("click", () => setAuthTab("login"));
  refs.tabRegister.addEventListener("click", () => setAuthTab("register"));

  refs.navNewOrder.addEventListener("click", () => setActiveView("new-order"));
  refs.navMyOrders.addEventListener("click", () => setActiveView("my-orders"));

  refs.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    renderFeedback(refs.feedbackBanner, "");
    try {
      await loginWithEmail({
        email: refs.loginForm.email.value,
        password: refs.loginForm.password.value,
      });
    } catch (err) {
      renderFeedback(refs.feedbackBanner, err.message, true);
    }
  });

  refs.registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (registerCooldownTimer) return;

    renderFeedback(refs.feedbackBanner, "");
    const submitBtn = refs.registerForm.querySelector('button[type="submit"]');

    const input = {
      full_name: refs.registerForm.full_name.value,
      email: refs.registerForm.email.value,
      phone: refs.registerForm.phone.value,
      password: refs.registerForm.password.value,
    };

    const check = validateRegisterInput(input);
    if (!check.valid) {
      renderFeedback(refs.feedbackBanner, check.reason, true);
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Registrando...";
    }

    try {
      const res = await registerClient(input);

      if (res?.session) {
        renderFeedback(refs.feedbackBanner, "¡Cuenta creada e iniciada correctamente!", false);
        resetRegisterButton(submitBtn);
      } else {
        renderFeedback(
          refs.feedbackBanner,
          `¡Registro exitoso! Revisa tu correo (${input.email.trim()}) y haz clic en el enlace de verificación para activar tu cuenta.`,
          false,
        );
        startRegisterCooldown(60, submitBtn, false);
      }
    } catch (err) {
      const rawMsg = err?.message ?? "";
      const retrySeconds = parseRetrySeconds(rawMsg);

      if (retrySeconds) {
        startRegisterCooldown(retrySeconds, submitBtn, true);
      } else if (/already registered|already exists/i.test(rawMsg)) {
        renderFeedback(
          refs.feedbackBanner,
          "Este correo ya está registrado. Intenta iniciar sesión o revisa tu correo para verificarlo.",
          true,
        );
        resetRegisterButton(submitBtn);
      } else if (/rate limit/i.test(rawMsg)) {
        renderFeedback(
          refs.feedbackBanner,
          "Se alcanzó el límite temporal de envío de correos de prueba. Intenta de nuevo más tarde.",
          true,
        );
        resetRegisterButton(submitBtn);
      } else {
        renderFeedback(
          refs.feedbackBanner,
          rawMsg || "No se pudo completar el registro. Intenta de nuevo.",
          true,
        );
        resetRegisterButton(submitBtn);
      }
    }
  });

  refs.btnLogout.addEventListener("click", async () => {
    unsubscribeRealtime?.();
    unsubscribeRealtime = null;
    clearOrderCooldown();
    await logoutClient();
    resetSessionState();
    setAuthTab("login");
  });

  const updateWindowPreview = () => {
    const info = formatWindowSummary(refs.orderForm.receiver_at.value);
    refs.windowSummary.textContent = info.text;
    refs.windowSummary.classList.toggle("helper-text--error", info.isError);
  };
  refs.orderForm.receiver_at.addEventListener("change", updateWindowPreview);

  refs.btnCaptureGps.addEventListener("click", async () => {
    try {
      const gps = await captureCurrentGps();
      setSessionState({ gps });
      renderGpsStatus(refs, gps);
    } catch (err) {
      renderGpsStatus(refs, getSessionState().gps, err.message);
    }
  });

  refs.btnClearGps.addEventListener("click", () => {
    setSessionState({ gps: null });
    renderGpsStatus(refs, null);
  });

  refs.orderForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isSubmittingOrder || orderCooldownTimer) return;

    renderFeedback(refs.feedbackBanner, "");

    const session = getSessionState().session;
    if (!session?.access_token) {
      renderFeedback(refs.feedbackBanner, "Sesión expirada. Inicia sesión nuevamente.", true);
      return;
    }

    const validation = validateClientOrderForm(
      {
        receiver_at: refs.orderForm.receiver_at.value,
        zone_label: refs.orderForm.zone_label.value,
        client_on_site: refs.orderForm.client_on_site.checked,
        location_reference: refs.orderForm.location_reference.value,
      },
      getSessionState().gps,
    );

    if (!validation.valid) {
      renderFeedback(refs.feedbackBanner, validation.reason, true);
      return;
    }

    isSubmittingOrder = true;
    if (refs.btnSubmitOrder) {
      refs.btnSubmitOrder.disabled = true;
      refs.btnSubmitOrder.textContent = "Enviando encargo...";
    }

    let orderCreated = false;
    try {
      const result = await createOrderViaEdgeFunction(session.access_token, validation.payload);
      orderCreated = true;

      const nextOrders = upsertOrderInList(getSessionState().orders, result.order);
      const nextPromo = await fetchPromoStatus(session.user.id).catch(
        () => getSessionState().promo,
      );
      setSessionState({ orders: nextOrders, promo: nextPromo });

      refs.orderForm.receiver_at.value = "";
      refs.orderForm.location_reference.value = "";
      setSessionState({ gps: null });
      renderGpsStatus(refs, null);
      updateWindowPreview();

      const channelMsg = result.notification?.fallback_used
        ? "Encargo creado (alerta enviada por Telegram fallback)."
        : "Encargo creado (alerta enviada por WhatsApp).";
      renderFeedback(refs.feedbackBanner, channelMsg, false);
      setActiveView("my-orders");
    } catch (err) {
      renderFeedback(refs.feedbackBanner, err.message, true);
    } finally {
      isSubmittingOrder = false;
      if (orderCreated) {
        startOrderCooldown(ORDER_COOLDOWN_SECONDS);
      } else if (!orderCooldownTimer) {
        resetOrderSubmitButton();
      }
    }
  });
}

subscribeState((state) => {
  renderSessionHeader(state, refs);
  renderPromoBadge(refs.promoBadge, state.promo);
  renderRealtimeIndicator(refs.realtimeIndicator, state.realtimeStatus);
  renderOrdersList(
    refs.ordersList,
    state.orders,
    state.promo.warningMinutes,
    handleTogglePowerOutage,
  );
  renderAlertsBanner(refs.alertsBanner, state.alerts, async (alertId) => {
    await acknowledgeAlert(alertId);
    const remaining = getSessionState().alerts.filter((a) => a.id !== alertId);
    setSessionState({ alerts: remaining });
  });
});

setAuthTab("login");
setActiveView("new-order");
renderGpsStatus(refs, null);
bindEvents();

subscribeAuthState(async (session) => {
  if (session) {
    try {
      await hydrateClientWorkspace(session);
    } catch (err) {
      renderFeedback(refs.feedbackBanner, err?.message || "No se pudo cargar tu sesión.", true);
    }
  } else {
    unsubscribeRealtime?.();
    clearOrderCooldown();
    resetSessionState();
    setAuthTab("login");
  }
});

getCurrentSession()
  .then(async (session) => {
    if (session) {
      await hydrateClientWorkspace(session);
    } else {
      renderSessionHeader(getSessionState(), refs);
    }
  })
  .catch((err) => {
    renderFeedback(refs.feedbackBanner, err?.message || "Error al comprobar la sesión.", true);
    renderSessionHeader(getSessionState(), refs);
  });
