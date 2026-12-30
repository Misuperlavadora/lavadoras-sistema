import { APP_CONFIG } from "../config.js";
import { supabase } from "./supabaseClient.js";

export async function fetchPromoStatus(clientId) {
  const [settingsRes, cycleRes] = await Promise.all([
    supabase
      .from("system_settings")
      .select("promo_free_after_five_enabled, promo_required_completed, expiration_warning_minutes")
      .eq("id", 1)
      .maybeSingle(),
    supabase.rpc("get_promo_cycle_completed_count", { p_client_id: clientId }),
  ]);

  if (settingsRes.error) throw settingsRes.error;
  if (cycleRes.error) throw cycleRes.error;

  const settings = settingsRes.data ?? {};
  const enabled = Boolean(settings.promo_free_after_five_enabled);
  const required = Number(settings.promo_required_completed ?? 5);
  const completedInCycle = Number(cycleRes.data ?? 0);

  return {
    enabled,
    required,
    warningMinutes: Number(settings.expiration_warning_minutes ?? 60),
    completed: completedInCycle,
    completedInCycle,
    nextIsFree: enabled && required > 0 && completedInCycle >= required,
  };
}

export async function fetchClientOrders(clientId) {
  const { data, error } = await supabase
    .from("rental_orders")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function fetchOpenAlerts(clientId) {
  const { data, error } = await supabase
    .from("order_expiration_alerts")
    .select("*")
    .eq("client_id", clientId)
    .is("acknowledged_at", null)
    .order("triggered_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function acknowledgeAlert(alertId) {
  const { error } = await supabase
    .from("order_expiration_alerts")
    .update({ acknowledged_at: new Date().toISOString() })
    .eq("id", alertId);
  if (error) throw error;
}

export async function setOrderPowerOutage(orderId, powerOutage) {
  const { data, error } = await supabase.rpc("toggle_order_power_outage", {
    p_order_id: orderId,
    p_power_outage: Boolean(powerOutage),
  });
  if (error) throw error;
  return data;
}

export async function createOrderViaEdgeFunction(accessToken, payload) {
  const res = await fetch(APP_CONFIG.CREATE_ORDER_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: APP_CONFIG.SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error ?? data?.message ?? "No se pudo registrar el encargo.");
  }
  return data;
}

export function subscribeClientRealtime(clientId, { onOrderChange, onAlertChange, onStatus }) {
  const channel = supabase
    .channel(`client-live-${clientId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "rental_orders",
        filter: `client_id=eq.${clientId}`,
      },
      (payload) => onOrderChange?.(payload),
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "order_expiration_alerts",
        filter: `client_id=eq.${clientId}`,
      },
      (payload) => onAlertChange?.(payload.new),
    )
    .subscribe((status) => onStatus?.(status));

  return () => {
    supabase.removeChannel(channel);
  };
}
