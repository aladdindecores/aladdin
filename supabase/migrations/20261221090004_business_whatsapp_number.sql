-- Marketplace: the WhatsApp number a buyer is sent to is a number the business has CONFIRMED.
--
-- Until now the product page offered organization_contacts.whatsapp_e164 whatever its state. Owner decision 2026-12-21: the number buyers
-- see is the business number by default; a business may name a different WhatsApp number, and that one is offered only once it is
-- confirmed (a WhatsApp code, app.organization_confirmed_phones). Order of answers: the business's own WhatsApp number when it is
-- confirmed, else the business number (organizations.contact_phone) when that is confirmed, else nothing: a number nobody proved is
-- never handed to a buyer. Same signature, same service-role-only door, still no row for a product that is not public.
create or replace function public.marketplace_public_product_contact(p_slug text)
returns table (whatsapp_e164 text, public_code text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_slug) > 120 then
    return;
  end if;
  return query
    select case
             when c.whatsapp_e164 is not null and app.organization_phone_is_confirmed(o.id, c.whatsapp_e164) then c.whatsapp_e164
             when o.contact_phone is not null and app.organization_phone_is_confirmed(o.id, o.contact_phone) then o.contact_phone
             else null
           end,
           p.public_code
      from public.marketplace_products p
      join public.organizations o on o.id = p.seller_organization_id
      left join public.organization_contacts c on c.organization_id = p.seller_organization_id
     where p.slug = p_slug and app.marketplace_product_is_public(p.id);
end;
$$;
comment on function public.marketplace_public_product_contact(text) is
  'WhatsApp number of the showroom that sells one public product, plus the product code, for the product page''s message button: its confirmed WhatsApp number, else its confirmed business number, else null. Service role only; no row for a product that is not public.';
revoke all on function public.marketplace_public_product_contact(text) from public, anon, authenticated, service_role;
grant execute on function public.marketplace_public_product_contact(text) to service_role;
