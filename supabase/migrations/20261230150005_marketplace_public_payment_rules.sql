-- What the published policy and terms must say about paying (ADR-0046): read by the legal pages, so the text follows the admin's settings.
-- Null while buyers pay the showroom. Nothing else of the settings is public.
create function public.marketplace_public_payment_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('change_mind_deduct', c.settings -> 'change_mind_deduct', 'pickup_enabled', c.settings -> 'pickup_enabled',
      'since', to_char(greatest(c.created_at, p.updated_at) at time zone 'Africa/Cairo', 'YYYY-MM-DD'))
    from public.marketplace_platform_settings p, app.marketplace_payment_settings_current() c
   where p.central_payment_enabled;
$$;
comment on function public.marketplace_public_payment_rules() is
  'Null while buyers pay the showroom; otherwise the deduction rule the refund policy prints and the day it took effect.';
revoke all on function public.marketplace_public_payment_rules() from public;
grant execute on function public.marketplace_public_payment_rules() to anon, authenticated;
