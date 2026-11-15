CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON public.transactions (user_id, transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_user_type_date ON public.transactions (user_id, type, transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_user_category ON public.transactions (user_id, category_id);
CREATE INDEX IF NOT EXISTS idx_transfers_user_date ON public.transfers (user_id, transaction_date);

CREATE OR REPLACE FUNCTION public.dashboard_summary(p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'MAYLIS: Rentang tanggal tidak valid.';
  END IF;

  WITH acc AS (
    SELECT id, initial_balance
    FROM public.accounts
    WHERE user_id = v_user AND is_active = true
  ),
  tx AS (
    SELECT t.*
    FROM public.transactions t
    JOIN acc ON acc.id = t.account_id
    WHERE t.user_id = v_user
  ),
  tr AS (
    SELECT t.*
    FROM public.transfers t
    WHERE t.user_id = v_user
  ),
  -- money currently held across active accounts
  total_now AS (
    SELECT
      (SELECT COALESCE(SUM(initial_balance), 0) FROM acc)
      + COALESCE((SELECT SUM(CASE WHEN type IN ('income','interest') THEN amount ELSE -amount END - fee_amount) FROM tx), 0)
      + COALESCE((SELECT SUM(t.amount) FROM tr t JOIN acc ON acc.id = t.to_account_id), 0)
      - COALESCE((SELECT SUM(t.amount + t.fee_amount) FROM tr t JOIN acc ON acc.id = t.from_account_id), 0) AS v
  ),
  -- money held at the start of the period (everything strictly before p_from)
  total_start AS (
    SELECT
      (SELECT COALESCE(SUM(initial_balance), 0) FROM acc)
      + COALESCE((SELECT SUM(CASE WHEN type IN ('income','interest') THEN amount ELSE -amount END - fee_amount) FROM tx WHERE transaction_date < p_from), 0)
      + COALESCE((SELECT SUM(t.amount) FROM tr t JOIN acc ON acc.id = t.to_account_id WHERE t.transaction_date < p_from), 0)
      - COALESCE((SELECT SUM(t.amount + t.fee_amount) FROM tr t JOIN acc ON acc.id = t.from_account_id WHERE t.transaction_date < p_from), 0) AS v
  ),
  ptx AS (SELECT * FROM tx WHERE transaction_date BETWEEN p_from AND p_to),
  ptr AS (SELECT * FROM tr WHERE transaction_date BETWEEN p_from AND p_to),
  sums AS (
    SELECT
      COALESCE((SELECT SUM(amount) FROM ptx WHERE type = 'income'), 0) AS income,
      COALESCE((SELECT SUM(amount) FROM ptx WHERE type = 'interest'), 0) AS interest,
      COALESCE((SELECT SUM(amount) FROM ptx WHERE type = 'expense'), 0) AS spending,
      COALESCE((SELECT SUM(amount) FROM ptx WHERE type = 'fee'), 0) AS bank_fees,
      COALESCE((SELECT SUM(fee_amount) FROM ptx), 0) AS tx_fees,
      COALESCE((SELECT SUM(fee_amount) FROM ptr), 0) AS transfer_fees,
      COALESCE((SELECT SUM(amount) FROM ptr), 0) AS transfers_total
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'total_money', (SELECT v FROM total_now),
    'starting_money', (SELECT v FROM total_start),
    'income', (SELECT income FROM sums),
    'interest', (SELECT interest FROM sums),
    'spending', (SELECT spending FROM sums),
    'fees', (SELECT bank_fees + tx_fees + transfer_fees FROM sums),
    'fee_breakdown', jsonb_build_object(
      'bank_fees', (SELECT bank_fees FROM sums),
      'transaction_fees', (SELECT tx_fees FROM sums),
      'transfer_fees', (SELECT transfer_fees FROM sums)
    ),
    'transfers_total', (SELECT transfers_total FROM sums),
    'cash_out', COALESCE((
      SELECT SUM(t.amount) FROM ptr t
      JOIN public.accounts fa ON fa.id = t.from_account_id
      JOIN public.accounts ta ON ta.id = t.to_account_id
      WHERE fa.type <> 'cash' AND ta.type = 'cash'
    ), 0),
    'cash_in', COALESCE((
      SELECT SUM(t.amount) FROM ptr t
      JOIN public.accounts fa ON fa.id = t.from_account_id
      JOIN public.accounts ta ON ta.id = t.to_account_id
      WHERE fa.type = 'cash' AND ta.type <> 'cash'
    ), 0),
    'spending_by_category', COALESCE((
      SELECT jsonb_agg(x ORDER BY (x->>'total')::numeric DESC)
      FROM (
        SELECT jsonb_build_object(
          'category_id', p.category_id,
          'name', COALESCE(c.name, 'Uncategorised'),
          'total', SUM(p.amount)
        ) AS x
        FROM ptx p
        LEFT JOIN public.categories c ON c.id = p.category_id
        WHERE p.type = 'expense'
        GROUP BY p.category_id, c.name
      ) s
    ), '[]'::jsonb),
    'spending_by_day', COALESCE((
      SELECT jsonb_agg(x ORDER BY x->>'date')
      FROM (
        SELECT jsonb_build_object('date', p.transaction_date, 'total', SUM(p.amount)) AS x
        FROM ptx p WHERE p.type = 'expense'
        GROUP BY p.transaction_date
      ) s
    ), '[]'::jsonb),
    'interest_by_account', COALESCE((
      SELECT jsonb_agg(x ORDER BY (x->>'total')::numeric DESC)
      FROM (
        SELECT jsonb_build_object('account_id', p.account_id, 'name', a.name, 'total', SUM(p.amount)) AS x
        FROM ptx p JOIN public.accounts a ON a.id = p.account_id
        WHERE p.type = 'interest'
        GROUP BY p.account_id, a.name
      ) s
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.dashboard_summary(date, date) FROM public;
GRANT EXECUTE ON FUNCTION public.dashboard_summary(date, date) TO authenticated;