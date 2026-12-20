-- Install manually on LearnScope Beta only. Keep out of shared migrations.
begin;
create schema if not exists beta_push;
revoke all on schema beta_push from public, anon, authenticated;
create table if not exists beta_push.devices (
  owner uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null references auth.sessions(id) on delete cascade,
  installation uuid unique not null,
  token text unique not null check (token ~ '^[a-f0-9]{64,254}$'),
  revision uuid unique not null default gen_random_uuid(),
  zone text not null,
  at_time time not null,
  quiet_start time not null,
  quiet_end time not null,
  weekends boolean not null,
  check (at_time < time '24:00' and quiet_start < time '24:00' and quiet_end < time '24:00')
);
create table if not exists beta_push.last_attempt (
  owner uuid primary key references auth.users(id) on delete cascade,
  local_day date not null
);
alter table beta_push.devices enable row level security;
alter table beta_push.last_attempt enable row level security;

-- Only the current session may read/update its preference. Never return tokens.
create or replace function public.beta_goal_settings(op text, prefs jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  phone uuid := (prefs->>'installation')::uuid;
  device text := lower(prefs->>'token');
begin
  if phone is null or prefs->>'owner' is distinct from uid::text or not exists (select 1 from auth.sessions where id=sid and user_id=uid) then
    raise exception 'Sign in again';
  end if;
  if op='attach' then
    -- A Keychain-only random installation ID lets a new session revoke a
    -- previous login on the same phone without ever reading its identity.
    delete from beta_push.devices where installation=phone and session_id<>sid;
  elsif op='disable' then
    delete from beta_push.devices where owner=uid and session_id=sid and installation=phone;
  elsif op='enable' then
    if not exists (select 1 from pg_catalog.pg_timezone_names where name=prefs->>'zone') then
      raise exception 'Invalid timezone';
    end if;
    -- Opting in transfers this device from any previous account.
    delete from beta_push.devices where owner=uid or token=device or installation=phone;
    insert into beta_push.devices(owner,session_id,installation,token,zone,at_time,quiet_start,quiet_end,weekends)
    values(uid,sid,phone,device,prefs->>'zone',(prefs->>'at')::time,(prefs->>'start')::time,
      (prefs->>'end')::time,(prefs->>'weekends')::boolean);
  elsif op='refresh' then
    update beta_push.devices set token=device, revision=gen_random_uuid()
      where owner=uid and session_id=sid and installation=phone and token<>device;
  elsif op is distinct from 'read' then
    raise exception 'Invalid operation';
  end if;
  return (select jsonb_build_object('at',to_char(at_time,'HH24:MI'),'start',to_char(quiet_start,'HH24:MI'),
    'end',to_char(quiet_end,'HH24:MI'),'weekends',weekends,'zone',zone)
    from beta_push.devices where owner=uid and session_id=sid and installation=phone);
end $$;
revoke all on function public.beta_goal_settings(text,jsonb) from public,anon;
grant execute on function public.beta_goal_settings(text,jsonb) to authenticated;

-- Ten-minute delivery window. Evaluate again at claim time, including quiet
-- hours, expiry and any preference changes while the worker was running.
create or replace view beta_push.due as
select d.*, local_now::date as today
from beta_push.devices d join auth.sessions s on s.id=d.session_id and s.user_id=d.owner
cross join lateral (select now() at time zone d.zone as local_now) clock
where (s.not_after is null or s.not_after>now())
  and (d.weekends or extract(isodow from local_now)<6)
  and local_now::time >= d.at_time
  and local_now < local_now::date + d.at_time + interval '10 minutes'
  and case when d.quiet_start<d.quiet_end then local_now::time < d.quiet_start or local_now::time >= d.quiet_end
           when d.quiet_start>d.quiet_end then local_now::time >= d.quiet_end and local_now::time < d.quiet_start
           else true end
  and not exists (select 1 from beta_push.last_attempt a where a.owner=d.owner and a.local_day>=local_now::date);

create or replace function public.beta_goal_candidates()
returns table (registration uuid, today text, items jsonb)
language sql security definer set search_path = '' as $$
  select d.revision,d.today::text,jsonb_agg(jsonb_build_object(
    'goal', to_jsonb(g) - array['title','original_text','tracker_question'],
    'rows', (select jsonb_agg(jsonb_build_object('recorded_at',(x.recorded_at at time zone d.zone)::date,
        'recent',x.created_at > now()-interval '4 hours',
        'statement',jsonb_build_object('result',jsonb_build_object(
          'duration',x.statement#>'{result,duration}',
          'extensions', jsonb_build_object(
            'https://learnscope.app/xapi/extensions/diagnostic', x.statement#>'{result,extensions,https://learnscope.app/xapi/extensions/diagnostic}',
            'https://learnscope.app/xapi/extensions/peer-rating', x.statement#>'{result,extensions,https://learnscope.app/xapi/extensions/peer-rating}',
            'https://learnscope.app/xapi/extensions/measurement', x.statement#>'{result,extensions,https://learnscope.app/xapi/extensions/measurement}'
          )))))
      from public.xapi_statements x where x.user_id=d.owner and (x.recorded_at at time zone d.zone)::date<=d.today
      and (x.skill_id=g.skill_id or exists (select 1 from public.xapi_statement_skills l
        where l.skill_id=g.skill_id and l.statement_id=x.id)))))
  from beta_push.due d join public.skills k on k.user_id=d.owner
  join public.skill_goals g on g.skill_id=k.id
  where g.status='active' and g.started_on<=d.today
  group by d.revision,d.today,d.zone,d.owner
$$;

create or replace function public.beta_goal_claim(registration uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare target beta_push.due%rowtype;
begin
  select * into target from beta_push.due where revision=registration;
  if not found then return null; end if;
  insert into beta_push.last_attempt as a values(target.owner,target.today)
    on conflict(owner) do update set local_day=excluded.local_day where a.local_day<excluded.local_day;
  if found then return target.token; end if;
  return null;
end $$;
create or replace function public.beta_goal_expire(registration uuid)
returns void language sql security definer set search_path = '' as $$
  delete from beta_push.devices where revision=registration
$$;
revoke all on function public.beta_goal_candidates(), public.beta_goal_claim(uuid), public.beta_goal_expire(uuid)
  from public,anon,authenticated;
grant execute on function public.beta_goal_candidates(), public.beta_goal_claim(uuid), public.beta_goal_expire(uuid)
  to service_role;
commit;
