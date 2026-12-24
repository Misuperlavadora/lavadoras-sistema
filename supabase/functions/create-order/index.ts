import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const internalSecret = Deno.env.get("INTERNAL_FUNCTION_SECRET")!;

  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: authError } = await userClient.auth.getUser();
  if (authError || !userData?.user) {
    return new Response(JSON.stringify({ error: "No autenticado" }), {
      status: 401,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const body = await req.json().catch(() => null);
  if (!body) {
    return new Response(JSON.stringify({ error: "JSON inválido" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  // Validación estricta de ventana <= 24h
  const startMs = Date.parse(body.receiver_at);
  const endMs = Date.parse(body.pickup_at);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs || endMs - startMs > MAX_WINDOW_MS) {
    return new Response(
      JSON.stringify({ error: "La ventana debe ser mayor a 0 y menor o igual a 24 horas." }),
      { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  }

  const reference = typeof body.location_reference === "string" ? body.location_reference.trim() : "";
  if (reference.length < 4 || reference.length > 400) {
    return new Response(
      JSON.stringify({ error: "Punto de referencia obligatorio (4 a 400 caracteres)." }),
      { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  }

  const gps = body.gps ?? null;
  if (gps !== null) {
    const validLat = typeof gps.lat === "number" && gps.lat >= -90 && gps.lat <= 90;
    const validLng = typeof gps.lng === "number" && gps.lng >= -180 && gps.lng <= 180;
    if (!validLat || !validLng) {
      return new Response(JSON.stringify({ error: "Coordenadas GPS inválidas." }), {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }
  }

  const adminClient = createClient(supabaseUrl, serviceKey);
  const clientId = userData.user.id;

  // Perfil del cliente
  const { data: profile, error: profileErr } = await adminClient
    .from("profiles")
    .select("full_name, email, phone")
    .eq("id", clientId)
    .single();

  if (profileErr || !profile) {
    return new Response(JSON.stringify({ error: "Perfil no encontrado." }), {
      status: 404,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  // Configuración global de promo
  const { data: settings } = await adminClient
    .from("system_settings")
    .select("promo_free_after_five_enabled, promo_required_completed")
    .eq("id", 1)
    .single();

  const promoEnabled = Boolean(settings?.promo_free_after_five_enabled);
  const requiredCompleted = settings?.promo_required_completed ?? 5;

  // Conteo de pedidos completados en el ciclo actual (reinicia tras último canje)
  const { data: cycleCount, error: cycleErr } = await adminClient.rpc(
    "get_promo_cycle_completed_count",
    { p_client_id: clientId },
  );

  if (cycleErr) {
    return new Response(JSON.stringify({ error: "Error evaluando promoción." }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const completedInCycle = Number(cycleCount ?? 0);
  const isPromoFree = promoEnabled && completedInCycle >= requiredCompleted;
  const zoneLabel =
    typeof body.zone_label === "string" && body.zone_label.trim().length > 0
      ? body.zone_label.trim().slice(0, 80)
      : "sin_zona";

  // Inserción atómica del encargo
  const { data: order, error: insertErr } = await adminClient
    .from("rental_orders")
    .insert({
      client_id: clientId,
      status: "queued",
      receiver_at: new Date(startMs).toISOString(),
      pickup_at: new Date(endMs).toISOString(),
      gps_lat: gps?.lat ?? null,
      gps_lng: gps?.lng ?? null,
      gps_accuracy_m: gps?.accuracy_m ?? null,
      location_reference: reference,
      zone_label: zoneLabel,
      client_on_site: Boolean(body.client_on_site),
      is_promo_free: isPromoFree,
      promo_snapshot_enabled: promoEnabled,
      promo_cycle_completed_count: completedInCycle,
    })
    .select()
    .single();

  if (insertErr || !order) {
    return new Response(JSON.stringify({ error: insertErr?.message ?? "No se pudo crear el pedido." }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  // Disparar notificación backend (WhatsApp -> fallback Telegram)
  let notificationResult = { channel: "telegram", status: "failed", fallback_used: true };
  try {
    const notifyRes = await fetch(`${supabaseUrl}/functions/v1/notify-order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": internalSecret,
      },
      body: JSON.stringify({
        order_id: order.id,
        client_name: profile.full_name,
        client_email: profile.email,
        client_phone: profile.phone,
        zone_label: order.zone_label,
        location_reference: order.location_reference,
        gps,
        client_on_site: order.client_on_site,
        receiver_at: order.receiver_at,
        pickup_at: order.pickup_at,
        is_promo_free: order.is_promo_free,
      }),
    });
    notificationResult = await notifyRes.json();
  } catch {
    // No abortar la creación si falla el proveedor externo; queda registrado en auditoría
  }

  return new Response(
    JSON.stringify({ order, notification: notificationResult }),
    { status: 201, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
  );
});
