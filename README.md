# Nevera

App web instalable (PWA) para compartir entre los miembros de un hogar:

- **Nevera**: lo que hay en casa, ordenado por fecha de caducidad.
- **Compra**: lo que hay que comprar. "Se acabó" pasa un producto a la compra; "Comprado" lo devuelve a la nevera con su nueva fecha.
- **Aviso diario** por notificación push con lo que está a punto de caducar.
- Login por email con código, hogares compartidos por código o enlace de invitación, cambios en tiempo real.

## Estructura

| Archivo | Qué es |
| :- | :- |
| `index.html`, `styles.css`, `app.js` | La app (JavaScript sin compilación, servida con GitHub Pages) |
| `config.js` | Claves públicas (Supabase publishable y VAPID pública) |
| `sw.js` | Service worker: caché sin conexión y avisos push |
| `vendor/` | supabase-js 2.120.1 (copia local, sin depender de un CDN) |
| `supabase/migrations/` | Tablas, permisos (RLS) y funciones de la base de datos |
| `supabase/functions/daily-expiry-alert/` | Edge Function que envía el aviso diario |
| `supabase/cron_aviso_diario.sql` | Programación diaria del aviso |
| `docs/PUESTA-EN-MARCHA.md` | Pasos para configurar Supabase |
