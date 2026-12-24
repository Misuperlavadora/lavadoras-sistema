const state = {
  session: null,
  profile: null,
  orders: [],
  alerts: [],
  gps: null,
  promo: {
    enabled: false,
    required: 5,
    warningMinutes: 60,
    completedInCycle: 0,
  },
  realtimeStatus: "SUBSCRIBING",
};

const listeners = new Set();

export function getSessionState() {
  return state;
}

export function setSessionState(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state);
}

export function resetSessionState() {
  state.session = null;
  state.profile = null;
  state.orders = [];
  state.alerts = [];
  state.gps = null;
  state.realtimeStatus = "CLOSED";
  for (const fn of listeners) fn(state);
}

export function subscribeState(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
