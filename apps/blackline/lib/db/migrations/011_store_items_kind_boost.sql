-- BlackWorld 3.1 : élargir la contrainte `store_items.kind` pour accepter les boosts temporaires.

ALTER TABLE store_items DROP CONSTRAINT IF EXISTS store_items_kind_check;

ALTER TABLE store_items
  ADD CONSTRAINT store_items_kind_check
  CHECK (kind IN ('weapon','shot','kill','skin','outfit','vehicle','boost'));
