-- Register the audit action of the product colour save (follow-up to 20261214110001, owner decision 2026-12-15).
--
-- WHY: marketplace_seller_product_colors_set records the audit action `product.colors_set`, and public.audit_log only accepts
-- the actions in ck_audit_action_known. 20261214110001 did not register it, so every colour save would have failed with a
-- CHECK violation. An applied migration is never edited, so the registration is its own migration.
--
-- Expand-only: adds one action to the allow-list (app.audit_actions_add never removes one). No function, grant or row changes.

select app.audit_actions_add(array['product.colors_set']);
