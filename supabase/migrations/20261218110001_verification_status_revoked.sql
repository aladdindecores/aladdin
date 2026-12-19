-- A professional verification an Admin takes back (or that is withdrawn because the profile dropped below 100%) is not a
-- rejection (the applicant did nothing wrong at decision time), not an expiry and not a cancellation by the applicant. It
-- needs its own terminal state so the decision history stays truthful. Added in its own migration: a new enum value cannot
-- be used in the transaction that adds it (same pattern as 20261015090029).
alter type public.verification_status add value if not exists 'revoked';
