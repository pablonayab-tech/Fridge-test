// Edge Function: aviso diario de caducidades.
// La llama pg_cron cada mañana. Busca productos "en casa" que caducan en los próximos
// AVISO_DIAS días (o ya caducados) y manda un push a todos los dispositivos de cada hogar.
//
// Secretos necesarios (Supabase > Edge Functions > Secrets):
//   VAPID_PUBLIC_KEY   clave pública VAPID (la misma que config.js)
//   VAPID_PRIVATE_KEY  clave privada VAPID (NUNCA en el repositorio)
//   VAPID_SUBJECT      mailto:tu-email o https://tu-web (identifica al remitente ante Apple/Google)
//   CRON_SECRET        texto aleatorio; pg_cron lo envía en la cabecera x-cron-secret
// Supabase añade solos SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.
//
// Al crearla, desactiva "Verify JWT": la autenticación la hace CRON_SECRET.

import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const AVISO_DIAS = 2;
const TZ = "Europe/Madrid";

function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Falta el secreto ${name}`);
  return v;
}

// Las claves VAPID se guardan en el formato habitual (base64url "raw");
// la librería las necesita como JWK.
function vapidJwk(publicB64: string, privateB64: string): webpush.ExportedVapidKeys {
  const raw = Uint8Array.from(atob(publicB64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  if (raw.length !== 65 || raw[0] !== 0x04) throw new Error("VAPID_PUBLIC_KEY no válida");
  const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const x = b64url(raw.slice(1, 33));
  const y = b64url(raw.slice(33, 65));
  return {
    publicKey: { kty: "EC", crv: "P-256", x, y, ext: true },
    privateKey: { kty: "EC", crv: "P-256", x, y, d: privateB64, ext: true },
  };
}

// Fecha de hoy y del límite en hora de Madrid, formato YYYY-MM-DD.
function madridDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

function describe(name: string, days: number): string {
  if (days < 0) return `${name} (caducado)`;
  if (days === 0) return `${name} (hoy)`;
  if (days === 1) return `${name} (mañana)`;
  return `${name} (en ${days} días)`;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!timingSafeEqual(req.headers.get("x-cron-secret") ?? "", env("CRON_SECRET"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });

  const today = madridDate();
  const limit = madridDate(AVISO_DIAS);

  // 1. Productos que caducan pronto, agrupados por hogar.
  const { data: products, error: pErr } = await db
    .from("products")
    .select("household_id, name, expires_on")
    .eq("status", "home")
    .not("expires_on", "is", null)
    .lte("expires_on", limit)
    .order("expires_on");
  if (pErr) return Response.json({ error: pErr.message }, { status: 500 });

  const byHousehold = new Map<string, { name: string; days: number }[]>();
  for (const p of products ?? []) {
    const list = byHousehold.get(p.household_id) ?? [];
    list.push({ name: p.name, days: daysBetween(today, p.expires_on) });
    byHousehold.set(p.household_id, list);
  }
  if (byHousehold.size === 0) return Response.json({ households: 0, sent: 0 });

  // 2. Miembros de esos hogares y sus dispositivos.
  const { data: members, error: mErr } = await db
    .from("household_members")
    .select("household_id, user_id")
    .in("household_id", [...byHousehold.keys()]);
  if (mErr) return Response.json({ error: mErr.message }, { status: 500 });

  const userIds = [...new Set((members ?? []).map((m) => m.user_id))];
  const { data: devices, error: dErr } = userIds.length
    ? await db.from("push_devices").select("endpoint, user_id, p256dh, auth").in("user_id", userIds)
    : { data: [], error: null };
  if (dErr) return Response.json({ error: dErr.message }, { status: 500 });

  // 3. Enviar.
  const vapidKeys = await webpush.importVapidKeys(
    vapidJwk(env("VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY")),
  );
  const server = await webpush.ApplicationServer.new({
    contactInformation: env("VAPID_SUBJECT"),
    vapidKeys,
  });

  let sent = 0;
  const gone: string[] = [];
  const failures: string[] = [];

  for (const [householdId, items] of byHousehold) {
    const expired = items.filter((i) => i.days < 0).length;
    const title = expired
      ? `Nevera: ${expired} caducado${expired > 1 ? "s" : ""} y ${items.length - expired} a punto`
      : `Nevera: ${items.length} producto${items.length > 1 ? "s" : ""} a punto de caducar`;
    const shown = items.slice(0, 5).map((i) => describe(i.name, i.days)).join(", ");
    const body = items.length > 5 ? `${shown} y ${items.length - 5} más` : shown;
    const payload = new TextEncoder().encode(JSON.stringify({ title, body, url: "./", tag: `caducidades-${householdId}` }));

    const memberIds = new Set((members ?? []).filter((m) => m.household_id === householdId).map((m) => m.user_id));
    for (const dev of (devices ?? []).filter((d) => memberIds.has(d.user_id))) {
      try {
        const subscriber = server.subscribe({ endpoint: dev.endpoint, keys: { p256dh: dev.p256dh, auth: dev.auth } });
        await subscriber.pushMessage(payload.buffer as ArrayBuffer, { ttl: 12 * 3600 });
        sent++;
      } catch (e) {
        if (e instanceof webpush.PushMessageError && (e.isGone() || e.response.status === 404)) {
          gone.push(dev.endpoint);
        } else {
          failures.push(String(e));
        }
      }
    }
  }

  // 4. Borrar dispositivos que ya no existen (app desinstalada, permiso retirado…).
  if (gone.length) await db.from("push_devices").delete().in("endpoint", gone);

  if (failures.length) console.error("Fallos de envío:", failures);
  return Response.json({ households: byHousehold.size, sent, removed: gone.length, failed: failures.length });
});
