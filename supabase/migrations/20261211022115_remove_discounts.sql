-- The club does not use standing discounts. A member's price is simply their own rate.
-- One-off reductions (e.g. a trainee bought food for the coach) are posted as ledger credits with a note.
alter table public.member_pricing
  drop constraint one_discount_kind,
  drop constraint discount_has_reason,
  drop column discount_cents,
  drop column discount_percent,
  drop column discount_reason;
