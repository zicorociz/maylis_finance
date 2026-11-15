-- ============ derived balance helpers ============

CREATE OR REPLACE FUNCTION public.calc_account_balance(_account_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT a.initial_balance FROM public.accounts a WHERE a.id = _account_id), 0)
       + COALESCE((SELECT SUM(
            CASE WHEN t.type IN ('income','interest') THEN t.amount ELSE -t.amount END - t.fee_amount
         ) FROM public.transactions t WHERE t.account_id = _account_id), 0)
       + COALESCE((SELECT SUM(tr.amount) FROM public.transfers tr WHERE tr.to_account_id = _account_id), 0)
       - COALESCE((SELECT SUM(tr.amount + tr.fee_amount) FROM public.transfers tr WHERE tr.from_account_id = _account_id), 0)
$$;

REVOKE ALL ON FUNCTION public.calc_account_balance(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE VIEW public.account_balances
WITH (security_invoker = true) AS
SELECT
  a.id AS account_id,
  a.user_id,
  a.name,
  a.institution_name,
  a.type,
  a.is_active,
  a.initial_balance,
  a.interest_enabled,
  a.interest_rate,
  a.admin_fee,
  a.notes,
  a.created_at,
  COALESCE(tx.income, 0)        AS income_total,
  COALESCE(tx.expense, 0)       AS expense_total,
  COALESCE(tx.interest, 0)      AS interest_total,
  COALESCE(tx.fees, 0)          AS fee_total,
  COALESCE(tin.amount_in, 0)    AS transfer_in_total,
  COALESCE(tout.amount_out, 0)  AS transfer_out_total,
  COALESCE(tout.fee_out, 0)     AS transfer_fee_total,
  a.initial_balance
    + COALESCE(tx.income, 0) + COALESCE(tx.interest, 0)
    - COALESCE(tx.expense, 0) - COALESCE(tx.fees, 0)
    + COALESCE(tin.amount_in, 0)
    - COALESCE(tout.amount_out, 0) - COALESCE(tout.fee_out, 0) AS balance
FROM public.accounts a
LEFT JOIN LATERAL (
  SELECT
    SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END)   AS income,
    SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END)  AS expense,
    SUM(CASE WHEN t.type = 'interest' THEN t.amount ELSE 0 END) AS interest,
    SUM(CASE WHEN t.type = 'fee' THEN t.amount ELSE 0 END) + SUM(t.fee_amount) AS fees
  FROM public.transactions t WHERE t.account_id = a.id
) tx ON true
LEFT JOIN LATERAL (
  SELECT SUM(tr.amount) AS amount_in FROM public.transfers tr WHERE tr.to_account_id = a.id
) tin ON true
LEFT JOIN LATERAL (
  SELECT SUM(tr.amount) AS amount_out, SUM(tr.fee_amount) AS fee_out
  FROM public.transfers tr WHERE tr.from_account_id = a.id
) tout ON true;

GRANT SELECT ON public.account_balances TO authenticated;
GRANT ALL ON public.account_balances TO service_role;

-- ============ shared guards ============

CREATE OR REPLACE FUNCTION public.assert_account_owned(_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.accounts WHERE id = _account_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'MAYLIS: Rekening tidak ditemukan.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_account_owned(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assert_non_negative(_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.calc_account_balance(_account_id) < 0 THEN
    RAISE EXCEPTION 'MAYLIS: Saldo rekening tidak mencukupi.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_non_negative(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assert_category_allowed(_category_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _category_id IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.categories
    WHERE id = _category_id AND (user_id IS NULL OR user_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'MAYLIS: Kategori tidak valid.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_category_allowed(uuid) FROM PUBLIC, anon, authenticated;

-- ============ transactions ============

CREATE OR REPLACE FUNCTION public.create_transaction(
  p_account_id uuid,
  p_type text,
  p_amount numeric,
  p_fee numeric DEFAULT 0,
  p_category_id uuid DEFAULT NULL,
  p_date date DEFAULT CURRENT_DATE,
  p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.'; END IF;
  IF p_type NOT IN ('income','expense','interest','fee') THEN
    RAISE EXCEPTION 'MAYLIS: Jenis transaksi tidak valid.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'MAYLIS: Nominal harus lebih dari Rp0.'; END IF;
  IF COALESCE(p_fee, 0) < 0 THEN RAISE EXCEPTION 'MAYLIS: Biaya tidak boleh negatif.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'MAYLIS: Tanggal tidak valid.'; END IF;

  PERFORM public.assert_account_owned(p_account_id);
  PERFORM public.assert_category_allowed(p_category_id);

  INSERT INTO public.transactions (user_id, account_id, category_id, type, amount, fee_amount, transaction_date, description)
  VALUES (v_user, p_account_id, p_category_id, p_type, p_amount, COALESCE(p_fee, 0), p_date, NULLIF(btrim(COALESCE(p_description,'')), ''))
  RETURNING id INTO v_id;

  PERFORM public.assert_non_negative(p_account_id);
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_transaction(
  p_id uuid,
  p_account_id uuid,
  p_type text,
  p_amount numeric,
  p_fee numeric DEFAULT 0,
  p_category_id uuid DEFAULT NULL,
  p_date date DEFAULT CURRENT_DATE,
  p_description text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_old_account uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.'; END IF;
  IF p_type NOT IN ('income','expense','interest','fee') THEN
    RAISE EXCEPTION 'MAYLIS: Jenis transaksi tidak valid.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'MAYLIS: Nominal harus lebih dari Rp0.'; END IF;
  IF COALESCE(p_fee, 0) < 0 THEN RAISE EXCEPTION 'MAYLIS: Biaya tidak boleh negatif.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'MAYLIS: Tanggal tidak valid.'; END IF;

  SELECT account_id INTO v_old_account FROM public.transactions WHERE id = p_id AND user_id = v_user;
  IF v_old_account IS NULL THEN RAISE EXCEPTION 'MAYLIS: Transaksi tidak ditemukan.'; END IF;

  PERFORM public.assert_account_owned(p_account_id);
  PERFORM public.assert_category_allowed(p_category_id);

  UPDATE public.transactions
     SET account_id = p_account_id,
         category_id = p_category_id,
         type = p_type,
         amount = p_amount,
         fee_amount = COALESCE(p_fee, 0),
         transaction_date = p_date,
         description = NULLIF(btrim(COALESCE(p_description,'')), '')
   WHERE id = p_id AND user_id = v_user;

  PERFORM public.assert_non_negative(p_account_id);
  IF v_old_account <> p_account_id THEN
    PERFORM public.assert_non_negative(v_old_account);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_transaction(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_account uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.'; END IF;
  DELETE FROM public.transactions WHERE id = p_id AND user_id = v_user RETURNING account_id INTO v_account;
  IF v_account IS NULL THEN RAISE EXCEPTION 'MAYLIS: Transaksi tidak ditemukan.'; END IF;
  PERFORM public.assert_non_negative(v_account);
END;
$$;

-- ============ transfers ============

CREATE OR REPLACE FUNCTION public.create_transfer(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount numeric,
  p_fee numeric DEFAULT 0,
  p_date date DEFAULT CURRENT_DATE,
  p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.'; END IF;
  IF p_from_account_id = p_to_account_id THEN
    RAISE EXCEPTION 'MAYLIS: Rekening sumber dan tujuan harus berbeda.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'MAYLIS: Nominal harus lebih dari Rp0.'; END IF;
  IF COALESCE(p_fee, 0) < 0 THEN RAISE EXCEPTION 'MAYLIS: Biaya tidak boleh negatif.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'MAYLIS: Tanggal tidak valid.'; END IF;

  PERFORM public.assert_account_owned(p_from_account_id);
  PERFORM public.assert_account_owned(p_to_account_id);

  INSERT INTO public.transfers (user_id, from_account_id, to_account_id, amount, fee_amount, transaction_date, description)
  VALUES (v_user, p_from_account_id, p_to_account_id, p_amount, COALESCE(p_fee, 0), p_date, NULLIF(btrim(COALESCE(p_description,'')), ''))
  RETURNING id INTO v_id;

  PERFORM public.assert_non_negative(p_from_account_id);
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_transfer(
  p_id uuid,
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount numeric,
  p_fee numeric DEFAULT 0,
  p_date date DEFAULT CURRENT_DATE,
  p_description text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_old_from uuid;
  v_old_to uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.'; END IF;
  IF p_from_account_id = p_to_account_id THEN
    RAISE EXCEPTION 'MAYLIS: Rekening sumber dan tujuan harus berbeda.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'MAYLIS: Nominal harus lebih dari Rp0.'; END IF;
  IF COALESCE(p_fee, 0) < 0 THEN RAISE EXCEPTION 'MAYLIS: Biaya tidak boleh negatif.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'MAYLIS: Tanggal tidak valid.'; END IF;

  SELECT from_account_id, to_account_id INTO v_old_from, v_old_to
  FROM public.transfers WHERE id = p_id AND user_id = v_user;
  IF v_old_from IS NULL THEN RAISE EXCEPTION 'MAYLIS: Transfer tidak ditemukan.'; END IF;

  PERFORM public.assert_account_owned(p_from_account_id);
  PERFORM public.assert_account_owned(p_to_account_id);

  UPDATE public.transfers
     SET from_account_id = p_from_account_id,
         to_account_id = p_to_account_id,
         amount = p_amount,
         fee_amount = COALESCE(p_fee, 0),
         transaction_date = p_date,
         description = NULLIF(btrim(COALESCE(p_description,'')), '')
   WHERE id = p_id AND user_id = v_user;

  PERFORM public.assert_non_negative(p_from_account_id);
  PERFORM public.assert_non_negative(p_to_account_id);
  PERFORM public.assert_non_negative(v_old_from);
  PERFORM public.assert_non_negative(v_old_to);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_transfer(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_from uuid;
  v_to uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sesi tidak valid. Silakan masuk kembali.'; END IF;
  DELETE FROM public.transfers WHERE id = p_id AND user_id = v_user
  RETURNING from_account_id, to_account_id INTO v_from, v_to;
  IF v_from IS NULL THEN RAISE EXCEPTION 'MAYLIS: Transfer tidak ditemukan.'; END IF;
  PERFORM public.assert_non_negative(v_from);
  PERFORM public.assert_non_negative(v_to);
END;
$$;

-- ============ execution grants ============

REVOKE ALL ON FUNCTION public.create_transaction(uuid,text,numeric,numeric,uuid,date,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_transaction(uuid,uuid,text,numeric,numeric,uuid,date,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_transaction(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_transfer(uuid,uuid,numeric,numeric,date,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_transfer(uuid,uuid,uuid,numeric,numeric,date,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_transfer(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_transaction(uuid,text,numeric,numeric,uuid,date,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_transaction(uuid,uuid,text,numeric,numeric,uuid,date,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_transaction(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_transfer(uuid,uuid,numeric,numeric,date,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_transfer(uuid,uuid,uuid,numeric,numeric,date,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_transfer(uuid) TO authenticated;