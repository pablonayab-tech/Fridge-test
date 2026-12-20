-- =====================================================================
-- Programar el aviso diario de caducidades (pegar en SQL Editor DESPUÉS de
-- crear la Edge Function "daily-expiry-alert" y sus secretos).
--
-- Antes de ejecutar, sustituye PEGA_AQUI_TU_CRON_SECRET por el mismo valor
-- que guardaste como secreto CRON_SECRET de la función.
-- ¡No guardes este archivo con el secreto dentro en el repositorio!
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Guardar la URL del proyecto y el secreto en Vault (cifrados), no en el código del cron.
select vault.create_secret('https://ecagppjryzrzozjlamwe.supabase.co', 'project_url');
select vault.create_secret('PEGA_AQUI_TU_CRON_SECRET', 'cron_secret');

-- Todos los días a las 08:00 UTC (09:00 en Madrid en invierno, 10:00 en verano).
select cron.schedule(
  'aviso-caducidades',
  '0 8 * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
               || '/functions/v1/daily-expiry-alert',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
               ),
    body    := '{}'::jsonb
  );
  $$
);

-- Para probarlo AHORA sin esperar a mañana, ejecuta solo esta línea:
-- select net.http_post(
--   url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/daily-expiry-alert',
--   headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
--   body := '{}'::jsonb);
--
-- Para ver si se ejecutó bien: select * from cron.job_run_details order by start_time desc limit 5;
-- Para ver la respuesta de la función:      select * from net._http_response order by created desc limit 5;
