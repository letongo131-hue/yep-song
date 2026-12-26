-- Lets the host console warn when no audience screen is following the game.
-- The audience page itself shows only a dim dot, so the warning has to appear here.
create function public.host_get_screens() returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  perform game.require_host();
  -- a connected screen refreshes seen_at about every 10 seconds
  return (select count(*)::int from game.displays where seen_at > now() - interval '20 seconds');
end $$;

revoke execute on function public.host_get_screens() from public, anon, authenticated;
grant execute on function public.host_get_screens() to authenticated;
