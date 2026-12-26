-- Stands in for the parts of Supabase the migration needs, so tests run on plain Postgres.
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
grant usage on schema public to anon, authenticated;
create schema auth; grant usage on schema auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create schema realtime;
create table realtime.messages (topic text, extension text, event text, payload jsonb);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select ''::text $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
  returns void language sql as $$ insert into realtime.messages values (topic, 'broadcast', event, payload) $$;
