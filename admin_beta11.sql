-- ============================================================================
-- Админка: выдача/забор 1.21.11-беты (бессрочно). Дополняет beta_1211.sql.
-- Запусти в Supabase SQL Editor -> Run. Повторный запуск безопасен.
-- ============================================================================

-- Редактор пользователя: добавлены действия beta11 (выдать навсегда) и no_beta11 (забрать).
create or replace function public.hope_admin_edit(p_token text, p_uid bigint, p_action text, p_days int) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_boss bigint := hope.boss(p_token);
  v_user hope.users;
  v_password text;
begin
  if v_boss is null then return json_build_object('error', 'not_admin'); end if;
  select * into v_user from hope.users where id = p_uid for update;
  if v_user.id is null then return json_build_object('error', 'no_user'); end if;
  if v_user.role = 'admin' and p_action in ('block', 'password') then return json_build_object('error', 'is_admin'); end if;
  if v_user.role = 'friend' and p_action = 'password' and not exists (select 1 from hope.users where id = v_boss and owner) then
    return json_build_object('error', 'not_owner');
  end if;

  if p_action = 'beta' then
    if p_days is null or p_days not between 1 and 3650 then return json_build_object('error', 'bad_number'); end if;
    update hope.users set beta_until = greatest(beta_until, now()) + make_interval(days => p_days) where id = p_uid;
  elsif p_action = 'no_beta' then
    update hope.users set beta_until = null where id = p_uid;
  elsif p_action = 'beta11' then
    update hope.users set beta11_until = 'infinity' where id = p_uid;
  elsif p_action = 'no_beta11' then
    update hope.users set beta11_until = null where id = p_uid;
  elsif p_action = 'block' then
    update hope.users set blocked = true where id = p_uid;
    delete from hope.sessions where user_id = p_uid;
  elsif p_action = 'unblock' then
    update hope.users set blocked = false where id = p_uid;
  elsif p_action = 'password' then
    v_password := encode(extensions.gen_random_bytes(6), 'hex');
    update hope.users set password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)) where id = p_uid;
    delete from hope.sessions where user_id = p_uid;
  elsif p_action = 'hwid' then
    update hope.users set hwid = null, hwid_at = null where id = p_uid;
  else
    return json_build_object('error', 'bad_action');
  end if;
  perform hope.note(p_uid, 'admin');
  return json_build_object('password', v_password);
end $$;

-- Список пользователей: добавлено поле beta11 (есть ли бессрочная 1.21.11-подписка).
create or replace function public.hope_admin_users(p_token text, p_search text, p_page int) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_search text := lower(trim(coalesce(p_search, '')));
begin
  if hope.boss(p_token) is null then return json_build_object('error', 'not_admin'); end if;
  return (
    with found as (
      select * from hope.users where v_search = '' or strpos(lower(name), v_search) > 0 or id::text = v_search
    )
    select json_build_object(
      'total', (select count(*) from found),
      'users', coalesce((select json_agg(json_build_object(
          'uid', t.id, 'name', t.name, 'role', t.role, 'created', t.created, 'seen', t.seen, 'blocked', t.blocked,
          'hwid_at', t.hwid_at,
          'beta', case when t.beta_until > now() then t.beta_until end,
          'beta11', case when t.beta11_until > now() then t.beta11_until end) order by t.id desc)
        from (select * from found order by id desc limit 30 offset 30 * greatest(coalesce(p_page, 0), 0)) t), '[]')));
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'hope\_%' loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
