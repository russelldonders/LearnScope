-- Beta only. Calling the edge endpoint requires a single-use, short-lived ticket.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create table beta_push.tickets (
  id uuid primary key default gen_random_uuid(),
  issued timestamptz not null default now(),
  check_only boolean not null
);
alter table beta_push.tickets enable row level security;

create function public.beta_goal_ticket(ticket uuid) returns boolean
language sql security definer set search_path='' as $$
  delete from beta_push.tickets where id=ticket and issued > now()-interval '90 seconds'
  returning check_only
$$;
revoke all on function public.beta_goal_ticket(uuid) from public, anon, authenticated;
grant execute on function public.beta_goal_ticket(uuid) to service_role;

create function beta_push.enqueue(probe boolean default false) returns bigint
language plpgsql security invoker set search_path='' as $$
declare ticket uuid;
begin
  delete from beta_push.tickets where issued <= now()-interval '90 seconds';
  if not probe and not exists(select 1 from beta_push.due) then return null; end if;
  insert into beta_push.tickets(check_only) values(probe) returning id into ticket;
  return net.http_post(
    url := 'https://ussqcmfxbbtncjvepuyn.supabase.co/functions/v1/beta-goal-reminders',
    headers := jsonb_build_object('Content-Type','application/json','x-beta-ticket',ticket),
    body := '{}'::jsonb, timeout_milliseconds := 45000
  );
end $$;
revoke all on function beta_push.enqueue(boolean) from public, anon, authenticated;
