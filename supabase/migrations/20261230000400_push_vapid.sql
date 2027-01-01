-- M24 — מפתחות VAPID להתראות בטלפון, שמורים ב-Vault. גרסה 20261230000400. דרגת סיכון R0: פונקציה חדשה בלבד.
-- למה: המפתח הפרטי לא עובר דרך אף אדם, צ'אט או קוד. ה-Edge Function chat-push יוצרת זוג מפתחות בפעם הראשונה,
-- ושומרת אותו כאן ב-Vault (כמו hevanti_identity_key). "הראשון שנשמר קובע": קריאות מקבילות מקבלות את אותו מפתח.
-- רק service_role (ה-Edge Function) רשאי לקרוא לפונקציה. הדפדפן מקבל רק את המפתח הציבורי, דרך chat-push.
-- נתונים קיימים: ללא שינוי. אין שינוי בסוד קיים ב-Vault ואין מחיקה.
-- שחזור: docs/db/rollback/20261230000400_push_vapid_rollback.sql
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261230000300') then
    raise exception 'Run 20261230000300_push_subscriptions.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261230000400') then
    raise exception 'Migration 20261230000400 already applied.';
  end if;
  if to_regclass('vault.secrets') is null or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Vault is required.';
  end if;
end $$;

-- p_candidate null: מחזיר את המפתחות השמורים (או null). עם מועמד: שומר אותו אם אין עדיין, ומחזיר את השמור.
create function public.push_vapid_keys(p_candidate jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  select decrypted_secret::jsonb into v from vault.decrypted_secrets where name = 'hevanti_push_vapid' limit 1;
  if v is not null or p_candidate is null then return v; end if;
  if jsonb_typeof(p_candidate->'publicKey') <> 'object' or jsonb_typeof(p_candidate->'privateKey') <> 'object'
     or coalesce(p_candidate->>'applicationServerKey', '') !~ '^[A-Za-z0-9_-]{80,100}$' then
    raise exception 'invalid VAPID keys' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('hevanti_push_vapid'));
  select decrypted_secret::jsonb into v from vault.decrypted_secrets where name = 'hevanti_push_vapid' limit 1;
  if v is null then
    perform vault.create_secret(p_candidate::text, 'hevanti_push_vapid', 'M24: Web Push VAPID key pair (JWK) for chat-push');
    v := p_candidate;
  end if;
  return v;
end;
$$;

revoke all on function public.push_vapid_keys(jsonb) from public, anon, authenticated;
grant execute on function public.push_vapid_keys(jsonb) to service_role;

insert into private.applied_migrations (version, name) values ('20261230000400', 'push_vapid');

commit;
