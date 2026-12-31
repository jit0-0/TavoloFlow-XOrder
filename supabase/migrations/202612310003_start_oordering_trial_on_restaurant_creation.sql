-- Start the agreed 14-day Starter trial automatically for each newly created restaurant.
-- No payment method is collected and no payment is attempted during the trial.

create unique index if not exists restaurant_subscriptions_one_current_per_restaurant
  on public.restaurant_subscriptions (restaurant_id)
  where status in ('trialing', 'active');

create or replace function public.start_oordering_trial_for_new_restaurant()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  starter_plan_id uuid;
  trial_start timestamptz := now();
  trial_end timestamptz := now() + interval '14 days';
begin
  select id into starter_plan_id
  from public.subscription_plans
  where code = 'starter' and is_active = true
  limit 1;

  if starter_plan_id is null then
    raise exception 'OORDERING Starter subscription plan is not configured';
  end if;

  insert into public.restaurant_subscriptions (
    restaurant_id, plan_id, status, billing_interval, provider,
    current_period_start, current_period_end, trial_ends_at,
    cancel_at_period_end, created_at, updated_at
  )
  values (
    new.id, starter_plan_id, 'trialing', 'month', 'oordering_trial',
    trial_start, trial_end, trial_end, false, trial_start, trial_start
  )
  on conflict (restaurant_id) where status in ('trialing', 'active')
  do nothing;

  return new;
end;
$$;

revoke all on function public.start_oordering_trial_for_new_restaurant() from public, anon, authenticated;

drop trigger if exists restaurants_start_oordering_trial on public.restaurants;
create trigger restaurants_start_oordering_trial
after insert on public.restaurants
for each row execute function public.start_oordering_trial_for_new_restaurant();

comment on function public.start_oordering_trial_for_new_restaurant()
is 'Starts one 14-day OORDERING Starter trial when a restaurant is created. Does not charge or create a payment method.';
