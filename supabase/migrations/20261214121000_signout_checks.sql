create table public.signout_checks (
  event_id uuid primary key,
  staff_id text not null references public.staff_profiles(id),
  recorded_at timestamptz not null,
  answer text not null check (answer in ('reported','none','outstanding')),
  reviewed_at timestamptz,
  reviewed_by uuid,
  check (reviewed_at is null or answer = 'outstanding')
);
create index signout_checks_recent on public.signout_checks(recorded_at desc);
alter table public.signout_checks enable row level security;
revoke all on public.signout_checks from public, anon, authenticated;
grant select on public.signout_checks to authenticated;
create policy manager_read on public.signout_checks for select to authenticated
  using ((select public.current_staff_role()) = 'manager');

create function public.checked_kiosk_clock_out(device_token text, target_staff_id text,
  candidate_pin text, expected_revision text, idempotency_key uuid, answer text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if answer is null or answer not in ('reported','none','outstanding') then
    return jsonb_build_object('ok',false,'code','invalid_request');
  end if;
  result := public.perform_device_kiosk_attendance_action(device_token,target_staff_id,
    candidate_pin,'clock_out',expected_revision,idempotency_key);
  if result->>'ok' = 'true' then
    insert into public.signout_checks(event_id,staff_id,recorded_at,answer)
      values ((result->>'eventId')::uuid,target_staff_id,(result->>'recordedAt')::timestamptz,answer)
      on conflict (event_id) do nothing;
    if not exists (select 1 from public.signout_checks s where s.event_id=(result->>'eventId')::uuid
      and s.answer=$6 and s.staff_id=$2) then
      return jsonb_build_object('ok',false,'code','idempotency_conflict');
    end if;
  end if;
  return result;
end $$;
revoke all on function public.checked_kiosk_clock_out(text,text,text,text,uuid,text) from public;
grant execute on function public.checked_kiosk_clock_out(text,text,text,text,uuid,text) to anon, authenticated;

create function public.review_signout_check(check_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.signout_checks set reviewed_at=now(), reviewed_by=auth.uid()
    where event_id=check_id and answer='outstanding' and reviewed_at is null
      and public.current_staff_role()='manager' and auth.uid() is not null;
$$;
revoke all on function public.review_signout_check(uuid) from public, anon;
grant execute on function public.review_signout_check(uuid) to authenticated;
