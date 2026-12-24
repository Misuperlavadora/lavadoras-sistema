import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

interface NotifyRequest {
  order_id: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  zone_label: string;
  location_reference: string;
  gps: { lat: number; lng: number; accuracy_m?: number | null } | null;
  client_on_site: boolean;
  receiver_at: string;
  pickup_at: string;
  is_promo_free: boolean;
}

function buildMessage(p: NotifyRequest): string {
  const gpsLine = p.gps
    ? `GPS: ${p.gps.lat.toFixed(6)}, ${p.gps.lng.toFixed(6)} (±${p.gps.accuracy_m ?? "?"}m)`
    : "GPS: No compartido";

  return [
    "🧺 *Nuevo encargo de lavadora (<= 24h)*",
    `• ID: ${p.order_id}`,
    `• Cliente: ${p.client_name} (${p.client_email})`,
    `• Teléfono: ${p.client_phone}`,
    `• Zona: ${p.zone_label}`,
    `• En sitio: ${p.client_on_site ? "Sí" : "No"}`,
    `• ${gpsLine}`,
    `• Referencia: ${p.location_reference}`,
    `• Recepción: ${p.receiver_at}`,
    `• Retiro máx: ${p.pickup_at}`,
    `• Promoción 5+1: ${p.is_promo_free ? "GRATIS (canjeada)" : "Tarifa normal"}`,
  ].join("\n");
}

async function sendWhatsApp(text: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const token = Deno.env.get("WHATSAPP_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const adminRecipient = Deno.env.get("WHATSAPP_ADMIN_PHONE");

  if (!token || !phoneNumberId || !adminRecipient) {
    return { ok: false, error: "WhatsApp no configurado en entorno." };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: adminRecipient,
        type: "text",
        text: { body: text.replace(/\*/g, "") },
      }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: JSON.stringify(data).slice(0, 300) };
    }
    return { ok: true, id: data?.messages?.[0]?.id ?? null };
  } catch (err) {
    return { ok: false, error: String(err).slice(0, 300) };
  } finally {
    clearTimeout(timeout);
  }
}

async function sendTelegram(text: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Deno.env.get("TELEGRAM_ADMIN_CHAT_ID");

  if (!botToken || !chatId) {
    return { ok: false, error: "Telegram no configurado en entorno." };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "Markdown",
      }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: JSON.stringify(data).slice(0, 300) };
    }
    return { ok: true, id: String(data?.result?.message_id ?? "") };
  } catch (err) {
    return { ok: false, error: String(err).slice(0, 300) };
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  const internalSecret = Deno.env.get("INTERNAL_FUNCTION_SECRET");
  const providedSecret = req.headers.get("x-internal-secret");
  if (!internalSecret || providedSecret !== internalSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const payload = (await req.json()) as NotifyRequest;
  const message = buildMessage(payload);

  // 1. Intentar WhatsApp Business
  const wa = await sendWhatsApp(message);
  await supabase.from("order_notifications").insert({
    order_id: payload.order_id,
    channel: "whatsapp",
    status: wa.ok ? "sent" : "failed",
    provider_message_id: wa.id ?? null,
    error_detail: wa.ok ? null : wa.error,
  });

  if (wa.ok) {
    return new Response(
      JSON.stringify({ channel: "whatsapp", status: "sent", fallback_used: false }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  // 2. Fallback automático a Telegram Bot
  const tg = await sendTelegram(message);
  await supabase.from("order_notifications").insert({
    order_id: payload.order_id,
    channel: "telegram",
    status: tg.ok ? "sent" : "failed",
    provider_message_id: tg.id ?? null,
    error_detail: tg.ok ? null : tg.error,
  });

  return new Response(
    JSON.stringify({
      channel: "telegram",
      status: tg.ok ? "sent" : "failed",
      fallback_used: true,
      whatsapp_error: wa.error,
      telegram_error: tg.error,
    }),
    { status: tg.ok ? 200 : 502, headers: { "Content-Type": "application/json" } },
  );
});
