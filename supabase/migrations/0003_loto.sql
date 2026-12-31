-- Lô tô, the second game. Additive: the song game's data and rules are not touched.
-- The MC draws numbers by hand and the host types them in. The database never draws a number.
-- Every table's ticket is stored here, so the call that fills a row finds its winner by itself.
-- To go back: supabase/rollback_0003.sql
begin;

create table game.event (
  id int primary key default 1 check (id = 1),
  active_game text not null default 'song' check (active_game in ('song','loto')),
  ended boolean not null default false              -- phones forget their login once this is true
);
insert into game.event default values;

create table game.loto (
  id int primary key default 1 check (id = 1),
  phase text not null default 'ready' check (phase in ('ready','playing','won','closed')),
  run int not null default 1,                       -- goes up on every reset, so phones drop old marks
  version bigint not null default 1
);
insert into game.loto default values;

create table game.loto_tickets (
  table_no int not null references game.tables(table_no) on delete cascade,
  ticket int not null check (ticket between 1 and 52),
  row_no int not null check (row_no between 1 and 9),
  numbers int[] not null check (cardinality(numbers) = 5),
  primary key (table_no, row_no),
  unique (ticket, row_no)
);

create table game.loto_calls (
  seq int primary key,
  number int not null unique check (number between 1 and 90),
  called_at timestamptz not null default now()
);

-- A table wins at most once in a game. Tables filled by the same number win together.
create table game.loto_wins (
  table_no int primary key references game.tables(table_no) on delete cascade,
  row_no int not null,
  seq int not null references game.loto_calls(seq) on delete cascade   -- the call that filled the row; undoing it removes the win
);

alter table game.event        enable row level security;
alter table game.loto         enable row level security;
alter table game.loto_tickets enable row level security;
alter table game.loto_calls   enable row level security;
alter table game.loto_wins    enable row level security;

-- ---------- what each page sees ----------
create function game.loto_view() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'phase', l.phase, 'run', l.run, 'version', l.version,
    'calls', (select coalesce(jsonb_agg(c.number order by c.seq), '[]'::jsonb) from game.loto_calls c),
    'winners', (select coalesce(jsonb_agg(jsonb_build_object('table_no', w.table_no, 'name', t.name, 'row_no', w.row_no,
                  'numbers', k.numbers, 'seq', w.seq) order by w.seq, w.table_no), '[]'::jsonb)
                from game.loto_wins w join game.tables t using (table_no) join game.loto_tickets k using (table_no, row_no)))
  from game.loto l where l.id = 1
$$;

-- The old functions keep their code and move aside. Wrappers with the old names add the new fields.
alter function game.screen_state() rename to song_screen_state;
create function game.screen_state() returns jsonb language sql stable set search_path = '' as $$
  select game.song_screen_state() || jsonb_build_object('active_game', e.active_game, 'ended', e.ended,
    'loto', case when e.active_game = 'loto' then game.loto_view() || jsonb_build_object(
      -- a count only: which tables are one number away is for the host
      'near', (select count(*) from (
                 select k.table_no from game.loto_tickets k
                 where not exists (select 1 from game.loto_wins w where w.table_no = k.table_no)
                   and (select count(*) from game.loto_calls c where c.number = any (k.numbers)) = 4
                 group by k.table_no) n)) end)
  from game.event e where e.id = 1
$$;

alter function public.get_captain_state(uuid, uuid) set schema game;
revoke execute on function game.get_captain_state(uuid, uuid) from public, anon, authenticated;
create function public.get_captain_state(p_token uuid, p_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb := game.get_captain_state(p_token, p_device); e game.event;
begin
  if not (s->>'ok')::boolean then return s; end if;
  select * into e from game.event where id = 1;
  return s || jsonb_build_object('active_game', e.active_game, 'ended', e.ended,
    'loto_next', (select phase <> 'closed' from game.loto where id = 1),
    'loto', case when e.active_game = 'loto' then game.loto_view() || jsonb_build_object(
      'rows', (select coalesce(jsonb_agg(k.numbers order by k.row_no), '[]'::jsonb)
               from game.loto_tickets k where k.table_no = (s->>'table_no')::int)) end);
end $$;

-- ---------- host ----------
-- Takes the lock every host action shares, and allows one action a second (Realtime limit).
create function game.loto_turn() returns text language plpgsql set search_path = '' as $$
begin
  perform game.require_host();
  perform 1 from game.state where id = 1 for update;
  if (select last_action_at from game.state where id = 1) > now() - interval '1 second' then return 'TOO_FAST'; end if;
  return null;
end $$;

create function game.loto_done(p_phase text) returns jsonb language plpgsql set search_path = '' as $$
begin
  update game.loto set phase = p_phase, version = version + 1 where id = 1;
  update game.state set last_action_at = now() where id = 1;
  perform game.poke();
  return jsonb_build_object('ok', true) || game.loto_view();
end $$;

create function game.fail(p_error text) returns jsonb language sql immutable set search_path = ''
as $$ select jsonb_build_object('ok', false, 'error', p_error) $$;

create function game.loto_tickets_match() returns boolean language sql stable set search_path = '' as $$
  select (select count(distinct table_no) = 52 and count(*) = 468 from game.loto_tickets)
     and not exists (select 1 from game.tables t where t.competing
                     and not exists (select 1 from game.loto_tickets k where k.table_no = t.table_no))
     and not exists (select 1 from game.loto_tickets k join game.tables t using (table_no) where not t.competing)
$$;

create function public.host_set_game(p_game text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn();
begin
  if bad is not null then return game.fail(bad); end if;
  if p_game is null or p_game not in ('song','loto') then return game.fail('NOT_ALLOWED'); end if;
  -- answers are coming in or waiting to be scored: finish or replay the round first
  if p_game = 'loto' and (select phase from game.state where id = 1) in ('guessing','locked') then
    return game.fail('ROUND_OPEN');
  end if;
  update game.event set active_game = p_game where id = 1;
  update game.state set last_action_at = now() where id = 1;
  perform game.poke();
  return jsonb_build_object('ok', true, 'active_game', p_game);
end $$;

-- After the last game: phones forget their login. Opening again needs every table to scan again.
create function public.host_end_event(p_ended boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn();
begin
  if bad is not null then return game.fail(bad); end if;
  if p_ended is null then return game.fail('NOT_ALLOWED'); end if;
  if not p_ended and (select ended from game.event where id = 1) then
    update game.tables set device_id = null, claimed_at = null, last_seen_at = null where true;
  end if;
  update game.event set ended = p_ended where id = 1;
  update game.state set last_action_at = now() where id = 1;
  perform game.poke();
  return jsonb_build_object('ok', true, 'ended', p_ended);
end $$;

-- p_rows: [{"table_no":1,"ticket":1,"row_no":1,"numbers":[1,2,3,4,5]}], 52 tables x 9 rows
create function public.host_loto_load(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  perform 1 from game.state where id = 1 for update;
  if (select phase from game.loto where id = 1) <> 'ready' then return game.fail('NOT_ALLOWED'); end if;
  delete from game.loto_tickets where true;
  insert into game.loto_tickets (table_no, ticket, row_no, numbers)
    select x.table_no, x.ticket, x.row_no, x.numbers
    from jsonb_to_recordset(p_rows) as x(table_no int, ticket int, row_no int, numbers int[]);
  if not game.loto_tickets_match()
     or exists (select 1 from game.loto_tickets k where (select count(distinct n) from unnest(k.numbers) n where n between 1 and 90) <> 5)
     or exists (select 1 from game.loto_tickets group by table_no having count(distinct ticket) <> 1) then
    raise exception 'BAD_TICKETS';                   -- also undoes the delete above
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.host_loto_start(p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  if l.phase <> 'ready' or (select active_game from game.event where id = 1) <> 'loto' then return game.fail('NOT_ALLOWED'); end if;
  if not game.loto_tickets_match() then return game.fail('TICKETS_MISSING'); end if;
  return game.loto_done('playing');
end $$;

create function public.host_loto_call(p_number int, p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto; n int;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  if l.phase <> 'playing' then return game.fail('NOT_ALLOWED'); end if;
  if p_number is null or p_number not between 1 and 90 then return game.fail('BAD_NUMBER'); end if;
  if exists (select 1 from game.loto_calls where number = p_number) then return game.fail('ALREADY_CALLED'); end if;
  select coalesce(max(seq), 0) + 1 into n from game.loto_calls;
  insert into game.loto_calls (seq, number) values (n, p_number);
  -- rows this very number completed. A row a winner filled earlier or later never counts again.
  insert into game.loto_wins (table_no, row_no, seq)
    select k.table_no, min(k.row_no), n from game.loto_tickets k
    where p_number = any (k.numbers)
      and (select count(*) from game.loto_calls c where c.number = any (k.numbers)) = 5
      and not exists (select 1 from game.loto_wins w where w.table_no = k.table_no)
    group by k.table_no;
  return game.loto_done(case when found then 'won' else 'playing' end);
end $$;

-- Takes back the last number and any win it caused.
create function public.host_loto_undo(p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  if l.phase = 'ready' or not exists (select 1 from game.loto_calls) then return game.fail('NOT_ALLOWED'); end if;
  delete from game.loto_calls where seq = (select max(seq) from game.loto_calls);
  return game.loto_done('playing');
end $$;

-- After a winner: play on for the next one. Also reopens a game that was ended by mistake.
create function public.host_loto_continue(p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  if l.phase not in ('won','closed') then return game.fail('NOT_ALLOWED'); end if;
  return game.loto_done('playing');
end $$;

create function public.host_loto_close(p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  if l.phase not in ('playing','won') then return game.fail('NOT_ALLOWED'); end if;
  return game.loto_done('closed');
end $$;

-- Clears numbers and winners. Keeps the tickets, every phone's login and the whole song game.
create function public.host_loto_reset(p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn();
begin
  if p_confirm is distinct from 'RESET' then raise exception 'CONFIRM_REQUIRED'; end if;
  if bad is not null then return game.fail(bad); end if;
  delete from game.loto_calls where true;
  update game.loto set run = run + 1 where id = 1;
  return game.loto_done('ready');
end $$;

-- Every ticket with how many numbers of each row are called.
create function public.host_loto_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform game.require_host();
  return jsonb_build_object('ready', game.loto_tickets_match(), 'tickets', (
    select coalesce(jsonb_agg(jsonb_build_object('table_no', x.table_no, 'ticket', x.ticket, 'rows', x.rows, 'have', x.have) order by x.table_no), '[]'::jsonb)
    from (select k.table_no, min(k.ticket) as ticket, jsonb_agg(k.numbers order by k.row_no) as rows,
                 jsonb_agg((select count(*) from game.loto_calls c where c.number = any (k.numbers)) order by k.row_no) as have
          from game.loto_tickets k group by k.table_no) x));
end $$;

-- ---------- permissions: phones and screens get no new function ----------
revoke all on game.event, game.loto, game.loto_tickets, game.loto_calls, game.loto_wins from public, anon, authenticated;
revoke execute on all functions in schema game from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in
           ('get_captain_state','host_set_game','host_end_event','host_loto_load','host_loto_start','host_loto_call','host_loto_undo',
            'host_loto_continue','host_loto_close','host_loto_reset','host_loto_state')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
    if f.proname = 'get_captain_state' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
