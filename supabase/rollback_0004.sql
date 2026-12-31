-- Takes 0004_no_prize_tables.sql out again: every table is ranked and can win. Keeps tables 53 and 54, names, scores and logins.
begin;
drop function public.host_loto_allow(int, bigint), public.host_set_table_on(int, boolean), public.host_loto_load(jsonb, int), public.host_get_state();
alter function game.host_get_state() set schema public;
revoke execute on function public.host_get_state() from public, anon;
grant execute on function public.host_get_state() to authenticated;
drop function game.loto_private();
delete from game.loto_calls where true;
delete from game.loto_tickets where true;
update game.loto set phase = 'ready', run = run + 1, version = version + 1 where id = 1;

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
  where t.competing
  group by t.table_no
$$;

create or replace function game.loto_view() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'phase', l.phase, 'run', l.run, 'version', l.version,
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
                 select k.table_no from game.loto_tickets k
                 where not exists (select 1 from game.loto_wins w where w.table_no = k.table_no)
                   and (select count(*) from game.loto_calls c where c.number = any (k.numbers)) = 4
                 group by k.table_no) n)) end)
  from game.event e where e.id = 1
$$;

create or replace function public.get_captain_state(p_token uuid, p_device uuid) returns jsonb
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

create or replace function game.loto_tickets_match() returns boolean language sql stable set search_path = '' as $$
  select (select count(distinct table_no) = 52 and count(*) = 468 from game.loto_tickets)
     and not exists (select 1 from game.tables t where t.competing
                     and not exists (select 1 from game.loto_tickets k where k.table_no = t.table_no))
     and not exists (select 1 from game.loto_tickets k join game.tables t using (table_no) where not t.competing)
$$;

create or replace function public.host_loto_call(p_number int, p_version bigint) returns jsonb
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

create or replace function public.host_loto_load(p_rows jsonb) returns jsonb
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
revoke execute on function public.host_loto_load(jsonb) from public, anon, authenticated;
grant execute on function public.host_loto_load(jsonb) to authenticated;
revoke execute on all functions in schema game from public, anon, authenticated;
alter table game.loto_tickets drop constraint loto_tickets_ticket_check;
alter table game.loto_tickets add constraint loto_tickets_ticket_check check (ticket between 1 and 52);
alter table game.loto drop column max_number;
alter table game.tables drop column prize;
commit;
notify pgrst, 'reload schema';
