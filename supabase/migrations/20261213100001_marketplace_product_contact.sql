-- Marketplace: the WhatsApp number a buyer is sent to from a product page.
--
-- The product page offers a WhatsApp button that opens a ready message to the showroom (product name, product code and link).
-- The number is the showroom's registered WhatsApp number (organization_contacts.whatsapp_e164). The owner decided on 2026-12-13 that
-- every showroom's number is offered this way on its product pages, whatever the show_whatsapp switch says; the switch still
-- governs every other place a contact is shown. This function is the ONLY door: service role only, it answers for one product
-- that is public right now (published, listed, enabled seller, Marketplace open) and returns nothing otherwise, so a draft or
-- withdrawn product never leaks its showroom's number. The application reads it on the server and builds the link.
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
    select c.whatsapp_e164, p.public_code
      from public.marketplace_products p
      left join public.organization_contacts c on c.organization_id = p.seller_organization_id
     where p.slug = p_slug and app.marketplace_product_is_public(p.id);
end;
$$;
comment on function public.marketplace_public_product_contact(text) is
  'WhatsApp number of the showroom that sells one public product, plus the product code, for the product page''s message button. Service role only; no row for a product that is not public.';
revoke all on function public.marketplace_public_product_contact(text) from public, anon, authenticated, service_role;
grant execute on function public.marketplace_public_product_contact(text) to service_role;
