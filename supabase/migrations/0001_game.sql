-- YEP "Sóng" masked singer game. All rules live here, so no phone can cheat the clock or the score.
-- Tables sit in the "game" schema, which must NOT be added to the API's exposed schemas.
-- Clients only ever call the functions in "public" listed at the bottom.

create schema if not exists game;
revoke all on schema game from public, anon, authenticated;

create table game.hosts (user_id uuid primary key);

create table game.employees (
  id uuid primary key default gen_random_uuid(),   -- random, means nothing outside this game
  full_name text not null check (length(trim(full_name)) > 0),
  department text not null default '',
  unique (full_name, department)
);

create table game.tables (
  table_no int primary key,
  name text not null,
  token uuid not null unique default gen_random_uuid(),   -- printed inside the QR
  device_id uuid unique,                                  -- the captain's phone
  claimed_at timestamptz,
  last_seen_at timestamptz,                               -- drives the online light on the attendance board
  competing boolean not null default true
);

create table game.rounds (
  round_no int primary key check (round_no between 1 and 5),
  mascot_name text not null,
  mascot_image_url text,
  singer_id uuid not null references game.employees(id),  -- SECRET until reveal
  singer_photo_url text,                                  -- SECRET until reveal
  hint1 text not null,                                    -- SECRET until shown
  hint2 text not null
);

create table game.state (
  id int primary key default 1 check (id = 1),
  phase text not null default 'waiting' check (phase in
    ('waiting','lobby','performing','guessing','locked','revealed','leaderboard','finale','finished')),
  round_no int not null default 0 check (round_no between 0 and 5),
  starts_at timestamptz,
  ends_at timestamptz,
  hint1_at timestamptz,
  hint2_at timestamptz,
  version bigint not null default 1,
  last_action_at timestamptz not null default '-infinity',
  screen_key uuid not null default gen_random_uuid(),           -- opens the big screen
  channel text not null default 'game-' || gen_random_uuid()    -- Realtime topic, told only to admitted devices
);
insert into game.state default values;

-- Big screens allowed to use Realtime. Captains are capped by the one-phone-per-table rule.
create table game.displays (device_id uuid primary key, seen_at timestamptz not null default now());

create table game.answers (
  round_no int not null references game.rounds(round_no),
  table_no int not null references game.tables(table_no),
  employee_id uuid not null references game.employees(id),
  received_at timestamptz not null,
  elapsed_ms int not null,
  hints_used int not null check (hints_used between 0 and 2),
  primary key (round_no, table_no)              -- one final answer per table per round
);

-- Holds no personal data, so results survive when names are deleted.
create table game.scores (
  round_no int not null,
  table_no int not null references game.tables(table_no),
  correct boolean not null,
  base int not null,
  speed int not null,
  streak int not null,
  bonus int not null,
  ms int not null default 0,                    -- answer time when correct, for ties
  points int generated always as (base + speed + bonus) stored,
  primary key (round_no, table_no)
);

alter table game.hosts     enable row level security;
alter table game.employees enable row level security;
alter table game.tables    enable row level security;
alter table game.rounds    enable row level security;
alter table game.state     enable row level security;
alter table game.displays  enable row level security;
alter table game.answers   enable row level security;
alter table game.scores    enable row level security;

-- ---------- scoring: change the numbers only here ----------
create function game.base_points(hints int) returns int language sql immutable set search_path = ''
as $$ select case hints when 0 then 500 when 1 then 400 else 300 end $$;

create function game.speed_points(ms int) returns int language sql immutable set search_path = ''
as $$ select round(700 * greatest(0, 1 - ms / 90000.0))::int $$;

create function game.streak_bonus(streak int) returns int language sql immutable set search_path = ''
as $$ select case when streak <= 1 then 0 when streak = 2 then 100 when streak = 3 then 200 else 300 end $$;

-- ---------- helpers ----------
create function game.require_host() returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from game.hosts where user_id = (select auth.uid())) then
    raise exception 'NOT_HOST';
  end if;
end $$;

-- A poke carries no data: clients refetch when they get one. A failure must never block the game.
-- Sent only by host_action, at most once a second: 1 + 53 listeners = 54 messages, under the Free plan's 100/s.
create function game.poke() returns void language plpgsql set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'poke', (select channel from game.state where id = 1), true);
exception when others then null;
end $$;

-- Total order. Ties: points, then number correct, then total time on correct answers, then table number.
create function game.standings(p_round int)
returns table (table_no int, total bigint, correct bigint, ms bigint, rnk bigint)
language sql stable set search_path = '' as $$
  select t.table_no,
         coalesce(sum(s.points), 0)::bigint,
         count(*) filter (where s.correct),
         coalesce(sum(s.ms), 0)::bigint,
         row_number() over (order by coalesce(sum(s.points), 0) desc,
                                     count(*) filter (where s.correct) desc,
                                     coalesce(sum(s.ms), 0),
                                     t.table_no)
  from game.tables t
  left join game.scores s on s.table_no = t.table_no and s.round_no <= p_round
  where t.competing
  group by t.table_no
$$;

create function game.record_answer(p_table int, p_employee uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  st game.state; a game.answers; t0 timestamptz := now();   -- arrival time, before any lock wait
begin
  select * into st from game.state where id = 1 for share;  -- blocks lock/reveal, not other tables

  select * into a from game.answers where round_no = st.round_no and table_no = p_table;
  if found then                                             -- retry after a lost reply: same result
    return jsonb_build_object('ok', true, 'repeat', true, 'employee_id', a.employee_id, 'elapsed_ms', a.elapsed_ms);
  end if;
  if not (select competing from game.tables where table_no = p_table) then
    return jsonb_build_object('ok', false, 'error', 'NOT_COMPETING');
  end if;
  if st.phase <> 'guessing' or t0 > st.ends_at + interval '1 second' then   -- 1 s network grace
    return jsonb_build_object('ok', false, 'error', 'CLOSED');
  end if;
  if t0 < st.starts_at then
    return jsonb_build_object('ok', false, 'error', 'NOT_OPEN');
  end if;
  if not exists (select 1 from game.employees where id = p_employee) then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_EMPLOYEE');
  end if;

  insert into game.answers values (
    st.round_no, p_table, p_employee, t0,
    least(90000, (extract(epoch from t0 - st.starts_at) * 1000)::int),
    -- a hint counts only once it has been up for 1 s, so nobody loses points mid-tap
    (case when st.hint1_at <= t0 - interval '1 second' then 1 else 0 end) +
    (case when st.hint2_at <= t0 - interval '1 second' then 1 else 0 end)
  ) on conflict do nothing;

  select * into a from game.answers where round_no = st.round_no and table_no = p_table;
  return jsonb_build_object('ok', true, 'repeat', false, 'employee_id', a.employee_id, 'elapsed_ms', a.elapsed_ms);
end $$;

create function game.score_round(p_round int) returns void language plpgsql set search_path = '' as $$
begin
  delete from game.scores where round_no = p_round;
  insert into game.scores (round_no, table_no, correct, base, speed, streak, bonus, ms)
  select p_round, x.table_no, x.ok,
         case when x.ok then game.base_points(x.hints_used) else 0 end,
         case when x.ok then game.speed_points(x.elapsed_ms) else 0 end,
         case when x.ok then x.prev + 1 else 0 end,
         case when x.ok then game.streak_bonus(x.prev + 1) else 0 end,
         case when x.ok then x.elapsed_ms else 0 end
  from (
    select t.table_no, a.hints_used, a.elapsed_ms,
           coalesce(a.employee_id = r.singer_id, false) as ok,
           coalesce(p.streak, 0) as prev
    from game.tables t
    join game.rounds r on r.round_no = p_round
    left join game.answers a on a.table_no = t.table_no and a.round_no = p_round
    left join game.scores  p on p.table_no = t.table_no and p.round_no = p_round - 1
    where t.competing
  ) x;
end $$;

-- Deletes every name: employees, singers, hints and who guessed whom. Table scores stay.
create function game.purge_people() returns void language plpgsql set search_path = '' as $$
begin
  delete from game.answers where true;
  delete from game.rounds where true;
  delete from game.employees where true;
end $$;

-- ---------- captain ----------
create function public.join_table(p_token uuid, p_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t game.tables;
begin
  if p_device is null then return jsonb_build_object('ok', false, 'error', 'NO_DEVICE'); end if;
  if (select phase from game.state where id = 1) = 'waiting' then
    return jsonb_build_object('ok', false, 'error', 'LOGIN_CLOSED');
  end if;
  -- one phone cannot hold two tables
  if exists (select 1 from game.tables where device_id = p_device and token <> p_token) then
    return jsonb_build_object('ok', false, 'error', 'OTHER_TABLE');
  end if;
  update game.tables set device_id = p_device, claimed_at = coalesce(claimed_at, now()), last_seen_at = now()
   where token = p_token and (device_id is null or device_id = p_device)
   returning * into t;
  if found then
      return jsonb_build_object('ok', true, 'table_no', t.table_no, 'name', t.name);
  end if;
  if exists (select 1 from game.tables where token = p_token) then
    return jsonb_build_object('ok', false, 'error', 'TAKEN');
  end if;
  return jsonb_build_object('ok', false, 'error', 'BAD_QR');
end $$;

-- For the page a QR opens before login. Reveals the table name and whether login is open, nothing else.
create function public.get_login_status(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'open', s.phase <> 'waiting', 'table_no', t.table_no,
                          'name', t.name, 'taken', t.device_id is not null)
                   from game.tables t cross join game.state s where t.token = p_token),
                  jsonb_build_object('ok', false, 'error', 'BAD_QR'))
$$;

create function public.get_directory(p_token uuid, p_device uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from game.tables where token = p_token and device_id = p_device) then raise exception 'NOT_CAPTAIN'; end if;
  if (select phase from game.state where id = 1) in ('waiting','finale','finished') then
    return '[]'::jsonb;                       -- nobody needs names before login or after the last answer
  end if;
  -- the department is sent only for people who share a name, where it is needed to tell them apart
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', full_name,
                   'dept', case when same > 1 then department end)), '[]'::jsonb)
          from (select *, count(*) over (partition by lower(full_name)) as same from game.employees) e);
end $$;

create function public.submit_answer(p_token uuid, p_device uuid, p_employee uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  select table_no into n from game.tables where token = p_token and device_id = p_device;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_CAPTAIN'); end if;
  return game.record_answer(n, p_employee);
end $$;

create function public.get_captain_state(p_token uuid, p_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t game.tables; st game.state; r game.rounds; shown boolean;
begin
  select * into t from game.tables where token = p_token and device_id = p_device;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_CAPTAIN'); end if;
  if t.last_seen_at is null or t.last_seen_at < now() - interval '10 seconds' then
    update game.tables set last_seen_at = now() where table_no = t.table_no and device_id = p_device;
  end if;
  select * into st from game.state where id = 1;
  select * into r from game.rounds where round_no = st.round_no;
  shown := st.phase in ('revealed','leaderboard','finale','finished');
  return jsonb_build_object(
    'ok', true, 'server_now', clock_timestamp(), 'version', st.version, 'channel', st.channel,
    'phase', st.phase, 'round_no', st.round_no, 'starts_at', st.starts_at, 'ends_at', st.ends_at,
    'table_no', t.table_no, 'table_name', t.name, 'competing', t.competing,
    'mascot_name', r.mascot_name,
    'hint1', case when st.hint1_at is not null then r.hint1 end,
    'hint2', case when st.hint2_at is not null then r.hint2 end,
    'answer', (select jsonb_build_object('employee_id', a.employee_id, 'elapsed_ms', a.elapsed_ms)
               from game.answers a where a.round_no = st.round_no and a.table_no = t.table_no),
    'result', case when shown then (select to_jsonb(s) from game.scores s
               where s.round_no = st.round_no and s.table_no = t.table_no) end,
    -- no rank during the finale: phones must not spoil the big screen
    'standing', case when st.phase in ('leaderboard','finished') then
               (select jsonb_build_object('rank', x.rnk, 'total', x.total)
                from game.standings(st.round_no) x where x.table_no = t.table_no) end,
    'past_singers', (select coalesce(jsonb_agg(p.singer_id), '[]'::jsonb) from game.rounds p
                     where p.round_no < st.round_no or (p.round_no = st.round_no and shown))
  );
end $$;

-- ---------- big screen (must never contain a secret) ----------
create function game.screen_state() returns jsonb
language plpgsql stable set search_path = '' as $$
declare st game.state; r game.rounds; shown boolean;
begin
  select * into st from game.state where id = 1;
  select * into r from game.rounds where round_no = st.round_no;
  shown := st.phase in ('revealed','leaderboard','finale','finished');
  return jsonb_build_object(
    'server_now', clock_timestamp(), 'version', st.version, 'phase', st.phase, 'round_no', st.round_no,
    'starts_at', st.starts_at, 'ends_at', st.ends_at,
    'mascot_name', r.mascot_name, 'mascot_image_url', r.mascot_image_url,
    'hint1', case when st.hint1_at is not null then r.hint1 end,
    'hint2', case when st.hint2_at is not null then r.hint2 end,
    'tables_total', (select count(*) from game.tables where competing),
    'attendance', case when st.phase in ('waiting','lobby') then
              (select coalesce(jsonb_agg(jsonb_build_object('table_no', table_no, 'name', name,
                 'joined', device_id is not null,
                 'online', coalesce(last_seen_at > now() - interval '25 seconds', false)) order by table_no), '[]'::jsonb)
               from game.tables where competing) end,
    'joined_count', (select count(*) from game.tables where competing and device_id is not null),
    'submitted', (select coalesce(jsonb_agg(jsonb_build_object('table_no', a.table_no, 'name', t.name)
                    order by a.received_at, a.table_no), '[]'::jsonb)
                  from game.answers a join game.tables t using (table_no) where a.round_no = st.round_no),
    'singer', case when shown then (select jsonb_build_object('name', e.full_name, 'dept', e.department,
                    'photo_url', r.singer_photo_url) from game.employees e where e.id = r.singer_id) end,
    'correct_tables', case when shown then (select coalesce(jsonb_agg(s.table_no order by s.points desc), '[]'::jsonb)
                    from game.scores s where s.round_no = st.round_no and s.correct) end,
    'standings', case when st.phase in ('leaderboard','finale','finished') then (
       select jsonb_agg(jsonb_build_object(
         'table_no', n.table_no, 'name', t.name, 'rank', n.rnk, 'total', n.total,
         'prev_rank', p.rnk, 'prev_total', p.total,
         'base', s.base, 'speed', s.speed, 'bonus', s.bonus, 'streak', s.streak) order by n.rnk)
       from game.standings(st.round_no) n
       join game.standings(st.round_no - 1) p using (table_no)
       join game.tables t using (table_no)
       left join game.scores s on s.table_no = n.table_no and s.round_no = st.round_no) end
  );
end $$;

-- channel is null for a fourth screen: it still works, by polling only
create function public.get_screen_state(p_key uuid, p_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st game.state; admitted boolean;
begin
  select * into st from game.state where id = 1;
  if p_key is distinct from st.screen_key or p_device is null then
    return jsonb_build_object('ok', false, 'error', 'BAD_KEY');
  end if;
  update game.displays set seen_at = now() where device_id = p_device and seen_at < now() - interval '10 seconds';
  if not exists (select 1 from game.displays where device_id = p_device) then
    perform pg_advisory_xact_lock(7301);                      -- two new screens cannot take the last slot together
    delete from game.displays where seen_at < now() - interval '60 seconds';
    if (select count(*) from game.displays) < 3 then
      insert into game.displays (device_id) values (p_device) on conflict do nothing;
    end if;
  end if;
  admitted := exists (select 1 from game.displays where device_id = p_device);
  return game.screen_state() || jsonb_build_object('ok', true, 'channel', case when admitted then st.channel end);
end $$;

-- ---------- host ----------
create function public.host_action(p_action text, p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st game.state; bad boolean := false;
begin
  perform game.require_host();
  select * into st from game.state where id = 1 for update;
  if st.version <> p_version then           -- double click, or a second console got there first
    return jsonb_build_object('ok', false, 'error', 'STALE', 'version', st.version);
  end if;

  if st.last_action_at > now() - interval '1 second' then    -- keeps Realtime under its per-second limit
    return jsonb_build_object('ok', false, 'error', 'TOO_FAST');
  end if;

  case p_action
  when 'open_login' then
    if st.phase = 'waiting' then update game.state set phase='lobby' where id=1; else bad := true; end if;
  when 'close_login' then                    -- phones already logged in stay logged in
    if st.phase = 'lobby' then update game.state set phase='waiting' where id=1; else bad := true; end if;
  when 'start_performance', 'start_anyway' then
    if p_action = 'start_performance' and st.phase = 'lobby'
       and exists (select 1 from game.tables where competing and device_id is null) then
      return jsonb_build_object('ok', false, 'error', 'TABLES_MISSING', 'missing',
        (select jsonb_agg(table_no order by table_no) from game.tables where competing and device_id is null));
    end if;
    if st.phase in ('lobby','leaderboard') and st.round_no < 5
       and exists (select 1 from game.rounds where round_no = st.round_no + 1) then
      update game.state set phase='performing', round_no=st.round_no+1,
        starts_at=null, ends_at=null, hint1_at=null, hint2_at=null where id=1;
    else bad := true; end if;
  when 'open_guessing' then
    if st.phase = 'performing' then          -- 3 s countdown, then 90 s
      update game.state set phase='guessing', starts_at=now()+interval '3 seconds',
        ends_at=now()+interval '93 seconds' where id=1;
    else bad := true; end if;
  when 'show_hint' then
    if st.phase = 'guessing' and now() between st.starts_at and st.ends_at and st.hint2_at is null then
      update game.state set hint2_at = case when st.hint1_at is not null then now() end,
                            hint1_at = coalesce(st.hint1_at, now()) where id=1;
    else bad := true; end if;
  when 'lock' then
    if st.phase = 'guessing' and (now() > st.ends_at + interval '1 second' or not exists (
         select 1 from game.tables t where t.competing and not exists (
           select 1 from game.answers a where a.table_no=t.table_no and a.round_no=st.round_no))) then
      update game.state set phase='locked' where id=1;
    else bad := true; end if;
  when 'reveal' then
    if st.phase = 'locked' then
      perform game.score_round(st.round_no);
      update game.state set phase='revealed' where id=1;
    else bad := true; end if;
  when 'undo_reveal' then                    -- wrong singer was set up: fix the round, reveal again
    if st.phase in ('revealed','leaderboard','finale') then
      delete from game.scores where round_no = st.round_no;
      update game.state set phase='locked' where id=1;
    else bad := true; end if;
  when 'leaderboard' then
    if st.phase = 'revealed' and st.round_no < 5 then update game.state set phase='leaderboard' where id=1;
    else bad := true; end if;
  when 'finale' then
    if st.phase = 'revealed' and st.round_no = 5 then update game.state set phase='finale' where id=1;
    else bad := true; end if;
  when 'finish' then
    if st.phase = 'finale' then            -- the game is over: names are deleted here
      perform game.purge_people();
      update game.state set phase='finished' where id=1;
    else bad := true; end if;
  when 'restart_round' then                  -- technical failure: replay this round from scratch
    if st.phase in ('guessing','locked') then
      delete from game.answers where round_no = st.round_no;
      update game.state set phase='performing', starts_at=null, ends_at=null, hint1_at=null, hint2_at=null where id=1;
    else bad := true; end if;
  else bad := true;
  end case;

  if bad then return jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED', 'phase', st.phase); end if;
  update game.state set version = version + 1, last_action_at = now() where id = 1 returning * into st;
  perform game.poke();
  return jsonb_build_object('ok', true, 'version', st.version, 'phase', st.phase, 'round_no', st.round_no);
end $$;

create function public.host_get_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare st game.state;
begin
  perform game.require_host();
  select * into st from game.state where id = 1;
  return jsonb_build_object(
    'screen', game.screen_state(), 'screen_key', st.screen_key,
    'rounds', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('singer_name', e.full_name) order by r.round_no), '[]'::jsonb)
               from game.rounds r join game.employees e on e.id = r.singer_id),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('table_no', t.table_no, 'name', t.name, 'token', t.token,
                 'competing', t.competing, 'joined', t.device_id is not null,
                 'online', coalesce(t.last_seen_at > now() - interval '25 seconds', false), 'last_seen_at', t.last_seen_at, 'answered', a.table_no is not null)
                 order by t.table_no), '[]'::jsonb)
               from game.tables t left join game.answers a on a.table_no = t.table_no and a.round_no = st.round_no),
    'correct_so_far', (select count(*) from game.answers a join game.rounds r using (round_no)
                       where a.round_no = st.round_no and a.employee_id = r.singer_id),
    'employees', (select count(*) from game.employees));
end $$;

create function public.host_get_directory() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform game.require_host();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'dept', department)), '[]'::jsonb) from game.employees);
end $$;

create function public.host_release_table(p_table int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  update game.tables set device_id = null, claimed_at = null, last_seen_at = null where table_no = p_table;
end $$;

-- a table's phone died: the host types the answer the captain shows on paper
create function public.host_submit_for(p_table int, p_employee uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  if not exists (select 1 from game.tables where table_no = p_table) then
    return jsonb_build_object('ok', false, 'error', 'NO_TABLE');
  end if;
  return game.record_answer(p_table, p_employee);
end $$;

create function game.require_lobby() returns void language plpgsql stable set search_path = '' as $$
begin
  if (select phase from game.state where id = 1) not in ('waiting','lobby') then raise exception 'GAME_RUNNING'; end if;
end $$;

-- rows: [{"name":"Nguyễn Trần Thiện","dept":"Kế toán"}]; replaces the whole list.
-- Two people with the same name and department must be told apart in dept, for example "Kế toán HN".
create function public.host_import_employees(p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; twice text;
begin
  perform game.require_host(); perform game.require_lobby();
  create temp table incoming on commit drop as
    select normalize(regexp_replace(trim(x.name), '\s+', ' ', 'g'), NFC) as name, coalesce(trim(x.dept), '') as dept
    from jsonb_to_recordset(p_rows) as x(name text, dept text);
  select string_agg(d.name || ' (' || d.dept || ')', ', ') into twice
    from (select name, dept from pg_temp.incoming group by name, dept having count(*) > 1) d;
  if twice is not null then raise exception 'DUPLICATE_PERSON: %', twice; end if;
  if exists (select 1 from game.rounds r join game.employees e on e.id = r.singer_id
             where not exists (select 1 from pg_temp.incoming i where i.name = e.full_name and i.dept = e.department)) then
    raise exception 'SINGER_MISSING';
  end if;
  insert into game.employees (full_name, department) select name, dept from pg_temp.incoming
    on conflict (full_name, department) do nothing;
  delete from game.employees e where not exists (
    select 1 from pg_temp.incoming i where i.name = e.full_name and i.dept = e.department);
  drop table pg_temp.incoming;
  select count(*) into n from game.employees; return n;
end $$;

-- rows: [{"table_no":1,"name":"Bàn 1","competing":true}]; keeps QR tokens of existing tables
create function public.host_save_tables(p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform game.require_host(); perform game.require_lobby();
  insert into game.tables (table_no, name, competing)
    select x.table_no, x.name, coalesce(x.competing, true)
    from jsonb_to_recordset(p_rows) as x(table_no int, name text, competing boolean)
  on conflict (table_no) do update set name = excluded.name, competing = excluded.competing;
  delete from game.tables t where not exists (
    select 1 from jsonb_to_recordset(p_rows) as x(table_no int) where x.table_no = t.table_no);
  select count(*) into n from game.tables; return n;
end $$;

-- One round. Allowed while running, but never for a round whose score already stands.
create function public.host_save_round(p_round int, p_mascot text, p_mascot_url text, p_singer uuid,
  p_photo_url text, p_hint1 text, p_hint2 text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  if exists (select 1 from game.scores where round_no = p_round) then raise exception 'ROUND_SCORED'; end if;
  insert into game.rounds values (p_round, p_mascot, p_mascot_url, p_singer, p_photo_url, p_hint1, p_hint2)
  on conflict (round_no) do update set mascot_name = excluded.mascot_name, mascot_image_url = excluded.mascot_image_url,
    singer_id = excluded.singer_id, singer_photo_url = excluded.singer_photo_url,
    hint1 = excluded.hint1, hint2 = excluded.hint2;
end $$;

-- wipes answers and scores after a rehearsal; keeps employees, tables, QR codes and rounds
create function public.host_reset(p_confirm text, p_release_captains boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  if p_confirm is distinct from 'RESET' then raise exception 'CONFIRM_REQUIRED'; end if;
  perform 1 from game.state where id = 1 for update;
  delete from game.scores where true;
  delete from game.answers where true;
  if p_release_captains then update game.tables set device_id = null, claimed_at = null, last_seen_at = null where true; end if;
  update game.state set phase='waiting', round_no=0, starts_at=null, ends_at=null, hint1_at=null, hint2_at=null,
    version = version + 1 where id = 1;
  perform game.poke();
end $$;

-- Delete names now, without waiting for the end of a game (cancelled event, or after a rehearsal).
create function public.host_purge_people(p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  if p_confirm is distinct from 'DELETE' then raise exception 'CONFIRM_REQUIRED'; end if;
  if (select phase from game.state where id = 1) not in ('waiting','lobby','finished') then raise exception 'GAME_RUNNING'; end if;
  perform game.purge_people();
end $$;

-- Safety net if the host forgets to press finish. The keep-awake job calls it; harmless if anyone else does.
create function public.housekeeping() returns text
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from game.state where id = 1 and round_no = 5 and phase in ('revealed','finale','finished')
             and last_action_at < now() - interval '12 hours')
     and exists (select 1 from game.employees) then
    perform game.purge_people();
    update game.state set phase='finished', version = version + 1 where id = 1;
  end if;
  return 'ok';
end $$;

-- used by the Realtime rule below: only the secret topic, never a guessed one
create function public.may_listen(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select channel = p_topic from game.state where id = 1), false)
$$;

-- ---------- permissions ----------
revoke all on all tables in schema game from public, anon, authenticated;
revoke execute on all functions in schema game from public, anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in
           ('join_table','get_login_status','may_listen','housekeeping','get_directory','submit_answer','get_captain_state','get_screen_state','host_action',
            'host_get_state','host_get_directory','host_release_table','host_submit_for','host_import_employees',
            'host_save_tables','host_save_round','host_reset','host_purge_people')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
    if f.proname not like 'host\_%' then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;

-- Clients may listen to pokes and never send them.
create policy "listen to game pokes" on realtime.messages for select to anon, authenticated
  using (public.may_listen((select realtime.topic())) and realtime.messages.extension = 'broadcast');
