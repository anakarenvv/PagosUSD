BEGIN;
CREATE TABLE IF NOT EXISTS public.payments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_name text NOT NULL, description text NOT NULL,
  customer_name text NOT NULL, buyer_name text NOT NULL,
  amount_usd numeric(14,2) NOT NULL CHECK(amount_usd > 0),
  quoted_exchange_rate numeric(10,4) NOT NULL CHECK(quoted_exchange_rate > 0),
  purchased_exchange_rate numeric(10,4) CHECK(purchased_exchange_rate > 0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','paid_in_advance')),
  due_date date,
  CONSTRAINT paid_requires_purchased_rate CHECK(status='pending' OR purchased_exchange_rate IS NOT NULL)
);
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS request_date date;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.payments ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE public.payments ALTER COLUMN updated_at SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS aspel_order text
  CHECK (
    aspel_order IS NULL
    OR aspel_order ~ '^[A-Za-z0-9]{1,50}$'
  );
-- Historical request/creation dates remain NULL because they are unknown.
COMMIT;
