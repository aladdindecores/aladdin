-- A quotation the supplier takes back is not a rejection: the buyer decided nothing. It gets its own terminal state, so the
-- history and the reports stay truthful. Added in its own migration: a new enum value cannot be used in the transaction
-- that adds it (same pattern as 20261218110001).
alter type public.quotation_status add value if not exists 'withdrawn';
