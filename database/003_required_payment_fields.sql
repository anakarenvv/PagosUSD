-- Run once as administrator, connected to the application database.
-- Existing incomplete records remain unchanged. Constraints apply to new rows
-- and any updated row, so legacy records must be completed when edited.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND conname = 'payments_required_request_fields'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_required_request_fields CHECK (
        due_date IS NOT NULL
        AND request_date IS NOT NULL
        AND aspel_order IS NOT NULL
        AND aspel_order ~ '^[A-Za-z0-9]{1,50}$'
        AND btrim(supplier_name) <> ''
        AND btrim(description) <> ''
        AND btrim(customer_name) <> ''
        AND btrim(buyer_name) <> ''
      ) NOT VALID;
  END IF;
END $$;
COMMIT;

-- Read-only check: records that need completion before validating history.
SELECT id, request_date, due_date, aspel_order
FROM public.payments
WHERE due_date IS NULL OR request_date IS NULL
   OR aspel_order IS NULL
   OR aspel_order !~ '^[A-Za-z0-9]{1,50}$'
   OR btrim(supplier_name) = '' OR btrim(description) = ''
   OR btrim(customer_name) = '' OR btrim(buyer_name) = ''
ORDER BY id;

-- Run separately only after fixing all incomplete historical rows:
-- ALTER TABLE public.payments
--   VALIDATE CONSTRAINT payments_required_request_fields;
