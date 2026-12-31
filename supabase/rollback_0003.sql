-- Takes 0003_loto.sql out again. The song game, its data and every login stay as they are.
begin;
drop function if exists public.host_set_game(text), public.host_end_event(boolean), public.host_loto_load(jsonb), public.host_loto_start(bigint),
  public.host_loto_call(int, bigint), public.host_loto_undo(bigint), public.host_loto_continue(bigint), public.host_loto_close(bigint),
  public.host_loto_reset(text), public.host_loto_state();
drop function public.get_captain_state(uuid, uuid);
alter function game.get_captain_state(uuid, uuid) set schema public;
revoke execute on function public.get_captain_state(uuid, uuid) from public;
grant execute on function public.get_captain_state(uuid, uuid) to anon, authenticated;
drop function game.screen_state();
alter function game.song_screen_state() rename to screen_state;
drop function game.loto_view(), game.loto_turn(), game.loto_done(text), game.fail(text), game.loto_tickets_match();
drop table game.loto_wins, game.loto_calls, game.loto_tickets, game.loto, game.event;
commit;
notify pgrst, 'reload schema';
