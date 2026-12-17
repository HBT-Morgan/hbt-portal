create or replace function public.wake_ghl_outbox() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  -- QA fixtures never wake the real processor
  if NEW.dedupe_key like 'qa-%' or exists(select 1 from public.profiles p where p.id = NEW.user_id and p.email like 'qa-%@hbt.example') then
    return NEW;
  end if;
  perform net.http_post(
    url := 'https://project--b900c4bc-8481-4c54-a0cb-1c777de91696.lovable.app/api/public/cron/ghl-outbox',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-token',(select token from private.cron_tokens where name='ghl_outbox')),
    body := '{"trigger":"enqueue"}'::jsonb, timeout_milliseconds := 30000);
  return NEW;
exception when others then
  return NEW; -- never block the write; the hourly sweep retries
end $$;
revoke execute on function public.wake_ghl_outbox() from public, anon, authenticated;
create trigger ghl_outbox_wake after insert on public.ghl_outbox for each row execute function public.wake_ghl_outbox();