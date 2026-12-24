import { supabase } from "./supabaseClient.js";

export async function fetchPromoSettings() {
  const { data, error } = await supabase
    .from("system_settings")
    .select("promo_free_after_five_enabled, promo_required_completed, expiration_warning_minutes, updated_at")
    .eq("id", 1)
    .single();
  if (error) throw error;
  return data;
}

export async function updatePromoEnabled(enabled, adminUserId) {
  const { data, error } = await supabase
    .from("system_settings")
    .update({
      promo_free_after_five_enabled: Boolean(enabled),
      updated_by: adminUserId,
    })
    .eq("id", 1)
    .select("promo_free_after_five_enabled, promo_required_completed, expiration_warning_minutes, updated_at")
    .single();
  if (error) throw error;
  return data;
}
