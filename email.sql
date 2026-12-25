-- ============================================================================
-- Почта к аккаунтам: привязка email + сброс пароля письмом (через Resend).
-- Дополняет schema.sql. Запусти ПОСЛЕ него. Повторный запуск безопасен.
--
-- ПЕРЕД работой сброса нужно один раз вписать ключ Resend (не через меня):
--   insert into hope.mailer (api_key, sender)
--   values ('re_ТВОЙ_КЛЮЧ', 'Hope <noreply@hopeclient.cc>')
--   on conflict (one) do update set api_key = excluded.api_key, sender = excluded.sender;
-- Домен в sender должен быть подтверждён в Resend (DNS), иначе письма не уйдут.
-- ============================================================================

create extension if not exists pg_net;

-- 1) Почта у аккаунта. Необязательна; у кого нет — привяжет в кабинете.
alter table hope.users add column if not exists email text;
create unique index if not exists users_email on hope.users (lower(email)) where email is not null;

-- 2) Ключ Resend и адрес отправителя. Одна строка, вписывает владелец (см. шапку).
create table if not exists hope.mailer (
  one boolean primary key default true check (one),
  api_key text not null,
  sender text not null default 'Hope <noreply@hopeclient.cc>'
);

-- 3) Отправка письма через Resend. Асинхронно (pg_net), ничего не ждём.
create or replace function hope.send_mail(p_to text, p_subject text, p_html text) returns void
language plpgsql set search_path = '' as $$
declare
  m hope.mailer;
begin
  select * into m from hope.mailer limit 1;
  if m.api_key is null then return; end if;  -- почта не настроена — тихо выходим
  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || m.api_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', m.sender, 'to', jsonb_build_array(p_to), 'subject', p_subject, 'html', p_html));
end $$;

-- 4) Проверка формата почты.
create or replace function hope.email_ok(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select p_email is not null and p_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(p_email) <= 254
$$;

-- 5) Регистрация: теперь можно сразу привязать почту (необязательно).
create or replace function public.hope_register(p_name text, p_password text, p_email text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_client text := 'new:' || coalesce(hope.client(), '-');
  v_id bigint;
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if p_name is null or p_name !~ '^[A-Za-z0-9_]{3,16}$' then return json_build_object('error', 'bad_name'); end if;
  if p_password is null or char_length(p_password) < 8 or octet_length(p_password) > 72 then
    return json_build_object('error', 'bad_password');
  end if;
  if v_email is not null and not hope.email_ok(v_email) then return json_build_object('error', 'bad_email'); end if;
  if hope.too_many(v_client, 5) then return json_build_object('error', 'wait'); end if;
  if exists (select 1 from hope.users where lower(name) = lower(p_name)) then return json_build_object('error', 'taken'); end if;
  if v_email is not null and exists (select 1 from hope.users where lower(email) = v_email) then return json_build_object('error', 'email_taken'); end if;
  insert into hope.users (name, password, email)
  values (p_name, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), v_email)
  on conflict do nothing returning id into v_id;
  if v_id is null then return json_build_object('error', 'taken'); end if;
  insert into hope.attempts (subject) values (v_client);
  perform hope.note(v_id, 'register');
  return hope.start_session(v_id);
end $$;

-- 6) Кабинет: показываем привязанную почту.
create or replace function public.hope_me(p_token text, p_hwid text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := hope.who(p_token);
  v_hwid text;
begin
  if v_id is null then return json_build_object('error', 'signed_out'); end if;
  v_hwid := hope.check_hwid(v_id, p_hwid);
  if v_hwid is not null then
    delete from hope.sessions where token = extensions.digest(coalesce(p_token, ''), 'sha256');
    return json_build_object('error', v_hwid);
  end if;
  update hope.users set seen = now() where id = v_id;
  return (
    select json_build_object(
      'uid', u.id, 'name', u.name, 'role', u.role, 'owner', u.owner, 'created', u.created,
      'beta', case when u.beta_until > now() then u.beta_until end,
      'beta11', case when u.beta11_until > now() then u.beta11_until end,
      'email', u.email,
      'hwid_at', u.hwid_at,
      'events', coalesce((select json_agg(json_build_object('kind', e.kind, 'at', e.at) order by e.at desc) from hope.events e where e.user_id = v_id), '[]'))
    from hope.users u where u.id = v_id);
end $$;

-- 7) Привязать/сменить почту (нужен текущий пароль).
create or replace function public.hope_set_email(p_token text, p_email text, p_password text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := hope.who(p_token);
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_id is null then return json_build_object('error', 'signed_out'); end if;
  if hope.too_many('setmail:' || v_id, 10) then return json_build_object('error', 'wait'); end if;
  if not hope.email_ok(v_email) then return json_build_object('error', 'bad_email'); end if;
  if not exists (select 1 from hope.users where id = v_id and password = extensions.crypt(coalesce(p_password, ''), password)) then
    insert into hope.attempts (subject) values ('setmail:' || v_id);
    return json_build_object('error', 'wrong');
  end if;
  if exists (select 1 from hope.users where lower(email) = v_email and id <> v_id) then return json_build_object('error', 'email_taken'); end if;
  update hope.users set email = v_email where id = v_id;
  perform hope.note(v_id, 'email');
  return '{}'::json;
end $$;

-- 8) Забыл пароль: новый пароль уходит на привязанную почту. Ответ всегда одинаковый,
--    чтобы нельзя было узнать, какие адреса зарегистрированы.
create or replace function public.hope_reset(p_email text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_client text := 'reset:' || coalesce(hope.client(), '-');
  v_user hope.users;
  v_password text;
begin
  if hope.too_many(v_client, 5) or hope.too_many('reset-mail:' || v_email, 3) then return json_build_object('error', 'wait'); end if;
  insert into hope.attempts (subject) values (v_client), ('reset-mail:' || v_email);
  if hope.email_ok(v_email) then
    select * into v_user from hope.users where lower(email) = v_email and not blocked;
    if v_user.id is not null then
      v_password := encode(extensions.gen_random_bytes(6), 'hex');
      update hope.users set password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)) where id = v_user.id;
      delete from hope.sessions where user_id = v_user.id;
      perform hope.note(v_user.id, 'password');
      perform hope.send_mail(v_email, 'Новый пароль Hope',
        '<p>Привет, ' || v_user.name || '!</p><p>Твой новый пароль для HopeClient:</p>' ||
        '<p style="font-size:20px"><b>' || v_password || '</b></p>' ||
        '<p>Войди с ним и смени пароль в кабинете. Если это был не ты — просто смени пароль.</p>');
    end if;
  end if;
  return '{}'::json;
end $$;

-- Права: сайт ходит ролью anon.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'hope\_%' loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
