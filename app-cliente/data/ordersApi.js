export async function fetchPromoStatus(clientId) {
  const [settingsRes, cycleRes] = await Promise.all([
    supabase
      .from("system_settings")
      .select("promo_free_after_five_enabled, promo_required_completed, expiration_warning_minutes")
      .eq("id", 1)
      .single(),
    supabase.rpc("get_promo_cycle_completed_count", { p_client_id: clientId }),
  ]);

  if (settingsRes.error) throw settingsRes.error;
  if (cycleRes.error) throw cycleRes.error;

  const enabled = Boolean(settingsRes.data.promo_free_after_five_enabled);
  const required = Number(settingsRes.data.promo_required_completed ?? 5);
  const completedInCycle = Number(cycleRes.data ?? 0);

  return {
    enabled,
    required,
    warningMinutes: Number(settingsRes.data.expiration_warning_minutes ?? 60),
    completed: completedInCycle,
    completedInCycle,
    nextIsFree: enabled && required > 0 && completedInCycle >= required,
  };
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
