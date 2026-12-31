-- Tables that play without prizes, two backup tables, and Lô tô tickets for 54 tables.
-- Clears the Lô tô test games, because every ticket is new. Touches no name, round, score, login or QR code.
-- To go back: supabase/rollback_0004.sql
begin;

alter table game.tables add column prize boolean not null default true;   -- false: never ranked, and wins Lô tô only if the host says so
-- Which tables these are is set only in the private copy of this file that the host runs, never in this public repository.
-- backups start switched off
insert into game.tables (table_no, name, competing)
  select n, 'Bàn ' || n, false from generate_series(53, 54) n where (select count(*) from game.tables) = 52
  on conflict (table_no) do nothing;

delete from game.loto_calls where true;
delete from game.loto_tickets where true;
update game.loto set phase = 'ready', run = run + 1, version = version + 1 where id = 1;
alter table game.loto add column max_number int not null default 90;
alter table game.loto_tickets drop constraint loto_tickets_ticket_check;
alter table game.loto_tickets add constraint loto_tickets_ticket_check check (ticket between 1 and 54);

-- Tables without prizes keep their points but hold no place, so nothing on the big screen can show them.
create or replace function game.standings(p_round int)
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
  where t.competing and t.prize
  group by t.table_no
$$;

create or replace function game.loto_view() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'phase', l.phase, 'run', l.run, 'version', l.version, 'max', l.max_number,
    'calls', (select coalesce(jsonb_agg(c.number order by c.seq), '[]'::jsonb) from game.loto_calls c),
    'winners', (select coalesce(jsonb_agg(jsonb_build_object('table_no', w.table_no, 'name', t.name, 'row_no', w.row_no,
                  'numbers', k.numbers, 'seq', w.seq) order by w.seq, w.table_no), '[]'::jsonb)
                from game.loto_wins w join game.tables t using (table_no) join game.loto_tickets k using (table_no, row_no)))
  from game.loto l where l.id = 1
$$;

create or replace function game.screen_state() returns jsonb language sql stable set search_path = '' as $$
  select game.song_screen_state() || jsonb_build_object('active_game', e.active_game, 'ended', e.ended,
    'loto', case when e.active_game = 'loto' then game.loto_view() || jsonb_build_object(
      -- a count only: which tables are one number away is for the host
      'near', (select count(*) from (
                 select k.table_no from game.loto_tickets k join game.tables t using (table_no)
                 where t.competing and t.prize and not exists (select 1 from game.loto_wins w where w.table_no = k.table_no)
                   and (select count(*) from game.loto_calls c where c.number = any (k.numbers)) = 4
                 group by k.table_no) n)) end)
  from game.event e where e.id = 1
$$;

create or replace function public.get_captain_state(p_token uuid, p_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb := game.get_captain_state(p_token, p_device); e game.event; no int;
begin
  if not (s->>'ok')::boolean then return s; end if;
  select * into e from game.event where id = 1;
  no := (s->>'table_no')::int;
  return s || jsonb_build_object('active_game', e.active_game, 'ended', e.ended,
    -- a table without a place still sees its own points
    'points', case when s->>'phase' in ('leaderboard','finished') and s->>'standing' is null
              then (select coalesce(sum(c.points), 0) from game.scores c where c.table_no = no) end,
    'loto_next', (select phase <> 'closed' from game.loto where id = 1),
    'loto', case when e.active_game = 'loto' then game.loto_view() || jsonb_build_object(
      'rows', (select coalesce(jsonb_agg(k.numbers order by k.row_no), '[]'::jsonb)
               from game.loto_tickets k where k.table_no = no)) end);
end $$;

-- Every table has a ticket, also a backup table that is switched off.
create or replace function game.loto_tickets_match() returns boolean language sql stable set search_path = '' as $$
  select (select count(distinct table_no) = 54 and count(*) = 486 from game.loto_tickets)
     and (select count(*) = 54 from game.tables)
$$;

create or replace function public.host_loto_call(p_number int, p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto; n int;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  if l.phase <> 'playing' then return game.fail('NOT_ALLOWED'); end if;
  if p_number is null or p_number not between 1 and l.max_number then return game.fail('BAD_NUMBER'); end if;
  if exists (select 1 from game.loto_calls where number = p_number) then return game.fail('ALREADY_CALLED'); end if;
  select coalesce(max(seq), 0) + 1 into n from game.loto_calls;
  insert into game.loto_calls (seq, number) values (n, p_number);
  -- Rows this very number completed. A row a winner filled earlier or later never counts again.
  insert into game.loto_wins (table_no, row_no, seq)
    select k.table_no, min(k.row_no), n from game.loto_tickets k join game.tables t using (table_no)
    where t.competing and t.prize and p_number = any (k.numbers)
      and (select count(*) from game.loto_calls c where c.number = any (k.numbers)) = 5
      and not exists (select 1 from game.loto_wins w where w.table_no = k.table_no)
    group by k.table_no;
  return game.loto_done(case when found then 'won' else 'playing' end);
end $$;

drop function public.host_loto_load(jsonb);
-- p_rows: 54 tables x 9 rows. p_max: numbers run from 1 to p_max.
create function public.host_loto_load(p_rows jsonb, p_max int) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  perform 1 from game.state where id = 1 for update;
  if (select phase from game.loto where id = 1) <> 'ready' then return game.fail('NOT_ALLOWED'); end if;
  if p_max is null or p_max not between 45 and 90 then raise exception 'BAD_TICKETS'; end if;
  delete from game.loto_tickets where true;
  insert into game.loto_tickets (table_no, ticket, row_no, numbers)
    select x.table_no, x.ticket, x.row_no, x.numbers
    from jsonb_to_recordset(p_rows) as x(table_no int, ticket int, row_no int, numbers int[]);
  if not game.loto_tickets_match()
     or exists (select 1 from game.loto_tickets k where (select count(distinct n) from unnest(k.numbers) n where n between 1 and p_max) <> 5)
     or exists (select 1 from game.loto_tickets group by table_no having count(distinct ticket) <> 1) then
    raise exception 'BAD_TICKETS';                   -- also undoes the delete above
  end if;
  update game.loto set max_number = p_max where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- Which tables without prizes have a full row, for the host's eyes only.
create function game.loto_private() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('table_no', x.table_no, 'name', x.name, 'row_no', x.row_no, 'numbers', x.numbers, 'seq', x.seq) order by x.seq desc, x.table_no), '[]'::jsonb)
  from (select distinct on (k.table_no) k.table_no, t.name, k.row_no, k.numbers, f.seq
        from game.loto_tickets k join game.tables t using (table_no)
        cross join lateral (select max(c.seq) as seq, count(*) as n from game.loto_calls c where c.number = any (k.numbers)) f
        where t.competing and not t.prize and f.n = 5
          and not exists (select 1 from game.loto_wins w where w.table_no = k.table_no)
        order by k.table_no, f.seq, k.row_no) x
$$;

-- The host lets such a table win after all. From here on it is a win like any other, on the latest number.
create function public.host_loto_allow(p_table int, p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bad text := game.loto_turn(); l game.loto; w jsonb;
begin
  if bad is not null then return game.fail(bad); end if;
  select * into l from game.loto where id = 1;
  if l.version is distinct from p_version then return game.fail('STALE'); end if;
  select x into w from jsonb_array_elements(game.loto_private()) x where (x->>'table_no')::int = p_table;
  if l.phase not in ('playing','won') or w is null then return game.fail('NOT_ALLOWED'); end if;
  insert into game.loto_wins (table_no, row_no, seq) values (p_table, (w->>'row_no')::int, (select max(seq) from game.loto_calls));
  return game.loto_done('won');
end $$;

-- Switches a table on or off at any time, for the backup tables. An off table cannot answer, win or hold up the start.
create function public.host_set_table_on(p_table int, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform game.require_host();
  update game.tables set competing = p_on where table_no = p_table and p_on is not null;
  if not found then return game.fail('NOT_ALLOWED'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- The host also sees which tables hold no place, and their points.
alter function public.host_get_state() set schema game;
create function public.host_get_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s jsonb := game.host_get_state();              -- checks the host
begin
  return s || jsonb_build_object(
    'unranked', (select coalesce(jsonb_agg(jsonb_build_object('table_no', t.table_no, 'name', t.name,
                   'total', (select coalesce(sum(c.points), 0) from game.scores c where c.table_no = t.table_no)) order by t.table_no), '[]'::jsonb)
                 from game.tables t where not t.prize),
    'loto_private', case when (select active_game from game.event where id = 1) = 'loto' then game.loto_private() else '[]'::jsonb end);
end $$;

revoke execute on all functions in schema game from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('host_loto_load','host_loto_allow','host_set_table_on','host_get_state')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
