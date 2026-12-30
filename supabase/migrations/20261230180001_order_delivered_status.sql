-- "Delivered" sits between in_progress and completed: the supplier says the order arrived, the buyer has not confirmed it yet.
-- Added in its own migration: a new enum value cannot be used in the transaction that adds it (same pattern as 20261230110001).
alter type public.order_status add value if not exists 'delivered' before 'completed';
