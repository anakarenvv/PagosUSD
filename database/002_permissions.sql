-- Run as database administrator after creating the payments_app login.
GRANT CONNECT ON DATABASE usd_payments_test TO payments_app;
GRANT USAGE ON SCHEMA public TO payments_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments TO payments_app;
