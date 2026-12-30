import { supabase } from "./supabaseClient.js";

export function subscribeAuthState(callback) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}

export async function getCurrentSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function fetchClientProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, full_name, email, phone, default_zone, default_reference")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function loginWithEmail({ email, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function registerClient({ full_name, email, phone, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();
  const redirectTo =
    "https://misuperlavadora.github.io/lavadoras-sistema/app-cliente/confirmado.html";

  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      emailRedirectTo: redirectTo,
      data: {
        full_name: full_name.trim(),
        phone: normalizedPhone,
        role: "client",
      },
    },
  });
  if (error) throw error;

  return data;
}

export async function logoutClient() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
