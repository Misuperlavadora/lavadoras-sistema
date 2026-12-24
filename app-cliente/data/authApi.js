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
    .single();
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

  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      data: {
        full_name: full_name.trim(),
        phone: normalizedPhone,
        role: "client",
      },
    },
  });
  if (error) throw error;

  if (data.user) {
    const { error: profileError } = await supabase.from("profiles").upsert({
      id: data.user.id,
      role: "client",
      full_name: full_name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
    });
    if (profileError) throw profileError;
  }

  return data;
}

export async function logoutClient() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
