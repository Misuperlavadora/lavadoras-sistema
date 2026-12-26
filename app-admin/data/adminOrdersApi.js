import { supabase } from "./supabaseClient.js";

export function subscribeAdminAuth(callback) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}

export async function getAdminSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function loginAdmin(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function logoutAdmin() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function verifyAdminRole(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, full_name, email")
    .eq("id", userId)
    .single();
  if (error) throw error;
  if (data.role !== "admin") {
    throw new Error("Acceso denegado: esta cuenta no tiene rol administrador.");
  }
  return data;
}

export async function fetchAllOrdersWithClients() {
  const { data: orders, error: ordersErr } = await supabase
    .from("rental_orders")
    .select("*")
    .order("created_at", { ascending: false });
  if (ordersErr) throw ordersErr;

  const clientIds = [...new Set((orders ?? []).map((o) => o.client_id))];
  let profilesMap = new Map();

  if (clientIds.length > 0) {
    const { data: profiles, error: profErr } = await supabase
      .from("profiles")
      .select("id, full_name, email, phone")
      .in("id", clientIds);
    if (profErr) throw profErr;
    profilesMap = new Map((profiles ?? []).map((p) => [p.id, p]));
  }

  return (orders ?? []).map((order) => ({
    ...order,
    client: profilesMap.get(order.client_id) ?? {
      full_name: "Cliente",
      email: "",
      phone: "",
    },
  }));
}

export async function updateOrderStatus(orderId, nextStatus, adminNotes = null) {
  const patch = { status: nextStatus };
  if (adminNotes !== null) patch.admin_notes = adminNotes;

  const { data, error } = await supabase
    .from("rental_orders")
    .update(patch)
    .eq("id", orderId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteClosedOrders() {
  const { data: closed, error: fetchErr } = await supabase
    .from("rental_orders")
    .select("id")
    .in("status", ["completed", "cancelled"]);
  if (fetchErr) throw fetchErr;

  const ids = (closed ?? []).map((o) => o.id);
  if (!ids.length) return 0;

  const { error: alertsErr } = await supabase
    .from("order_expiration_alerts")
    .delete()
    .in("order_id", ids);
  if (alertsErr) throw alertsErr;

  const { error: delErr } = await supabase
    .from("rental_orders")
    .delete()
    .in("id", ids);
  if (delErr) throw delErr;

  return ids.length;
}

export async function fetchOpenAdminAlerts() {
  const { data, error } = await supabase
    .from("order_expiration_alerts")
    .select("*")
    .is("acknowledged_at", null)
    .order("triggered_at", { ascending: false })
    .limit(25);
  if (error) throw error;
  return data ?? [];
}

export async function acknowledgeAdminAlert(alertId) {
  const { error } = await supabase
    .from("order_expiration_alerts")
    .update({ acknowledged_at: new Date().toISOString() })
    .eq("id", alertId);
  if (error) throw error;
}

export function subscribeAdminRealtime({ onOrderChange, onAlertInsert, onStatus }) {
  const channel = supabase
    .channel("admin-live-ops")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "rental_orders" },
      (payload) => onOrderChange?.(payload),
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "order_expiration_alerts" },
      (payload) => onAlertInsert?.(payload.new),
    )
    .subscribe((status) => onStatus?.(status));

  return () => {
    supabase.removeChannel(channel);
  };
}
