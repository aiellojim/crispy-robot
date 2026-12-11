-- 每日 email digest 排程：平日台灣 08:30（UTC 00:30，週一到週五）。
-- 套用前先在 Vault 建一個 secret（值自己產生一串隨機字，和 Edge Function 的 DIGEST_CRON_SECRET 設成同一個值）：
--   select vault.create_secret('<隨機字串>', 'digest_cron_secret');
-- 不把任何 key 寫進 repo；URL 用專案 ref 組。
select cron.unschedule('send-digest') where exists (select 1 from cron.job where jobname = 'send-digest');
select cron.schedule(
  'send-digest',
  '30 0 * * 1-5',
  $$
  select net.http_post(
    url     := 'https://yqoingcpcryrcpnhkjzu.supabase.co/functions/v1/send-digest',
    body    := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-digest-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'digest_cron_secret')
    )
  )
  $$
);
