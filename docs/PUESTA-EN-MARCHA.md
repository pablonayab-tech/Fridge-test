# Puesta en marcha del MVP (Supabase)

Pasos que hay que hacer una sola vez en el panel de Supabase (https://supabase.com/dashboard),
en el proyecto `ecagppjryzrzozjlamwe`. Tiempo total: 45-60 minutos.

> Las claves secretas (clave privada VAPID, CRON_SECRET, service_role) **nunca** van al repositorio.
> Solo se pegan en el panel de Supabase.

## 1. Crear las tablas y los permisos (5 min)

1. Menú izquierdo → **SQL Editor** → **New query**.
2. Copia entero el archivo `supabase/migrations/20261220_001_mvp_hogares.sql`, pégalo y pulsa **Run**.
3. Debe terminar con "Success. No rows returned".
4. Opcional: la tabla antigua de la prueba ya no se usa. Puedes borrarla con `drop table if exists public.push_subscriptions;`.

## 2. Login por email (20-30 min)

### 2.1 Dirección de la app
**Authentication → URL Configuration**:
- **Site URL**: la dirección de GitHub Pages (Settings → Pages del repositorio; normalmente `https://pablonayab-tech.github.io/Fridge-test/`).
- **Redirect URLs** → Add URL: la misma dirección.

### 2.2 Que el email lleve el código
En iPhone, la app instalada no recibe el enlace del email (se abre en Safari), así que el login usa un **código**.
**Authentication → Emails → Templates → Magic Link**, cambia el asunto y el cuerpo por:

- Asunto: `Tu código para Nevera: {{ .Token }}`
- Cuerpo:
  ```html
  <h2>Tu código para entrar en Nevera</h2>
  <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
  <p>O pulsa aquí si estás en el mismo navegador: <a href="{{ .ConfirmationURL }}">Entrar</a></p>
  <p>Si no lo has pedido tú, ignora este email.</p>
  ```

Haz lo mismo en la plantilla **Confirm signup** (es la que reciben los usuarios nuevos).

### 2.3 Proveedor de correo propio (necesario para compartir)
El correo incluido en Supabase solo envía a los miembros del equipo del proyecto y tiene un límite muy bajo.
Para que lleguen emails a tu familia o a clientes hace falta un SMTP propio:
1. Crea una cuenta gratuita en un proveedor de email transaccional (por ejemplo Brevo o Resend) y verifica el remitente.
2. Copia sus datos SMTP (host, puerto, usuario, contraseña).
3. **Authentication → Emails → SMTP Settings** → activa *Custom SMTP* y pégalos.

Para comercializar, lo correcto es usar un dominio propio (p. ej. `avisos@tuapp.com`); con un Gmail como remitente muchos emails acabarán en spam.

## 3. Aviso diario de caducidades (15 min)

### 3.1 Crear la función
1. **Edge Functions → Deploy a new function → Via Editor**.
2. Nombre: `daily-expiry-alert`.
3. Borra el código de ejemplo y pega `supabase/functions/daily-expiry-alert/index.ts`. Pulsa **Deploy**.
4. En los ajustes de la función, desactiva **Verify JWT** (puede aparecer como "Enforce JWT verification") (la protege `CRON_SECRET`).

### 3.2 Secretos de la función
**Edge Functions → Secrets** → añade:

| Nombre | Valor |
| :- | :- |
| `VAPID_PUBLIC_KEY` | la misma que `VAPID_PUBLIC` en `config.js` |
| `VAPID_PRIVATE_KEY` | la clave privada VAPID (te la da Claude por chat; guárdala también en tu gestor de contraseñas) |
| `VAPID_SUBJECT` | `mailto:` seguido de tu email de contacto |
| `CRON_SECRET` | un texto largo aleatorio |

### 3.3 Programarlo
1. **SQL Editor → New query**, pega `supabase/cron_aviso_diario.sql`.
2. Sustituye `PEGA_AQUI_TU_CRON_SECRET` por el mismo `CRON_SECRET` y pulsa **Run**.
3. Se ejecutará cada día a las 09:00 de Madrid (10:00 en horario de verano).

## 4. Prueba completa (10 min)

1. Abre la app en el móvil. En iPhone: Compartir → **Añadir a pantalla de inicio** y ábrela desde el icono.
2. Entra con tu email y el código, y crea tu hogar.
3. Añade un producto que caduque hoy.
4. Ajustes (⚙︎) → **Activar avisos en este dispositivo**.
5. En el SQL Editor ejecuta la línea de prueba comentada al final de `cron_aviso_diario.sql`. Debe llegarte el aviso.
6. Ajustes → **Compartir enlace** y mándaselo a alguien de casa: al entrar con ese enlace se une a tu hogar.
