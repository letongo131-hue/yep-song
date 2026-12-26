-- ONLY if you already ran an earlier version of 0001_game.sql. Deletes ALL game data, then run 0001_game.sql again.
drop policy if exists "listen to game pokes" on realtime.messages;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in
           ('join_table','get_login_status','may_listen','housekeeping','host_purge_people','get_directory','submit_answer','get_captain_state',
            'get_screen_state','host_action','host_get_state','host_get_screens','host_get_directory','host_release_table',
            'host_submit_for','host_import_employees','host_save_tables','host_save_round','host_reset')
  loop execute format('drop function %s cascade', f.sig); end loop;
end $$;
drop schema if exists game cascade;
