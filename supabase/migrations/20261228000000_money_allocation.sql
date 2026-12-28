-- Money allocation and investment readiness.
--  * account_purposes: an optional job per account (operasional, darurat, tabungan,
--    investasi). No row means automatic. Balances are never copied or split here.
--  * money_profiles: the settings the readiness rules need. No money moves through it.
--  * public.money_health_snapshot(): read-only aggregates from the authoritative ledger.
--    The pockets and the readiness status are derived from them at read time.
--  * Writes go through RPCs only. Pro-only settings are rejected here, not in the UI.
-- Only new objects are created; no earlier table, view or function changes.
-- Safe to run more than once.
BEGIN;

CREATE TABLE IF NOT EXISTS public.money_profiles (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 dependents_profile text CHECK(dependents_profile IN ('single','supporting','family','irregular')),
 manual_monthly_expense numeric(15,2) CHECK(manual_monthly_expense>0 AND manual_monthly_expense<=999999999999.99 AND manual_monthly_expense::text<>'NaN'),
 has_high_interest_debt boolean,
 custom_multiplier smallint CHECK(custom_multiplier IN (3,6,9,12)),
 manual_ef_target numeric(15,2) CHECK(manual_ef_target>0 AND manual_ef_target<=999999999999.99 AND manual_ef_target::text<>'NaN'),
 risk_profile text CHECK(risk_profile IN ('conservative','moderate','aggressive')),
 horizon text CHECK(horizon IN ('lt1','y1_3','gt3')),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.account_purposes (
 user_id uuid NOT NULL,
 account_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('operasional','darurat','tabungan','investasi')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,account_id),
 FOREIGN KEY(user_id,account_id) REFERENCES public.accounts(user_id,id) ON DELETE CASCADE
);

ALTER TABLE public.money_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_purposes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.money_profiles,public.account_purposes FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.money_profiles,public.account_purposes TO authenticated,service_role;
DROP POLICY IF EXISTS member_read ON public.money_profiles;
CREATE POLICY member_read ON public.money_profiles FOR SELECT TO authenticated USING(user_id=auth.uid() AND (SELECT private.has_access()));
DROP POLICY IF EXISTS member_read ON public.account_purposes;
CREATE POLICY member_read ON public.account_purposes FOR SELECT TO authenticated USING(user_id=auth.uid() AND (SELECT private.has_access()));

-- ============ settings (partial update: only the keys sent are changed, null clears) ============
-- An upsert of settings is naturally safe to retry, so it takes no request id. It moves no
-- money, so assert_history does not apply. Changes are audited.
CREATE OR REPLACE FUNCTION public.save_money_profile(p_payload jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; k text; v jsonb; old public.money_profiles%ROWTYPE; nxt public.money_profiles%ROWTYPE;
BEGIN
 u:=private.lock_member();
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
 FOR k,v IN SELECT * FROM jsonb_each(p_payload) LOOP
  IF k NOT IN ('dependents_profile','manual_monthly_expense','has_high_interest_debt','custom_multiplier','manual_ef_target','risk_profile','horizon') THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  CONTINUE WHEN v='null'::jsonb;
  IF k IN ('custom_multiplier','manual_ef_target','risk_profile','horizon') AND NOT private.is_pro(u) THEN RAISE EXCEPTION 'MAYLIS: This setting is a Lifetime Pro feature.'; END IF;
  IF k IN ('manual_monthly_expense','manual_ef_target') THEN
   IF jsonb_typeof(v)<>'string' OR (v#>>'{}') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' THEN RAISE EXCEPTION 'MAYLIS: Enter a valid amount with at most two decimal places.'; END IF;
   PERFORM private.assert_money((v#>>'{}')::numeric,false,false);
  ELSIF k='has_high_interest_debt' THEN
   IF jsonb_typeof(v)<>'boolean' THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  ELSIF k='custom_multiplier' THEN
   IF jsonb_typeof(v)<>'number' OR (v#>>'{}') NOT IN ('3','6','9','12') THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  ELSIF jsonb_typeof(v)<>'string'
   OR (k='dependents_profile' AND (v#>>'{}') NOT IN ('single','supporting','family','irregular'))
   OR (k='risk_profile' AND (v#>>'{}') NOT IN ('conservative','moderate','aggressive'))
   OR (k='horizon' AND (v#>>'{}') NOT IN ('lt1','y1_3','gt3'))
  THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.';
  END IF;
 END LOOP;

 SELECT * INTO old FROM public.money_profiles WHERE user_id=u;
 nxt:=old;
 nxt.user_id:=u;
 IF p_payload ? 'dependents_profile' THEN nxt.dependents_profile:=p_payload->>'dependents_profile'; END IF;
 IF p_payload ? 'manual_monthly_expense' THEN nxt.manual_monthly_expense:=(p_payload->>'manual_monthly_expense')::numeric; END IF;
 IF p_payload ? 'has_high_interest_debt' THEN nxt.has_high_interest_debt:=(p_payload->>'has_high_interest_debt')::boolean; END IF;
 IF p_payload ? 'custom_multiplier' THEN nxt.custom_multiplier:=(p_payload->>'custom_multiplier')::smallint; END IF;
 IF p_payload ? 'manual_ef_target' THEN nxt.manual_ef_target:=(p_payload->>'manual_ef_target')::numeric; END IF;
 IF p_payload ? 'risk_profile' THEN nxt.risk_profile:=p_payload->>'risk_profile'; END IF;
 IF p_payload ? 'horizon' THEN nxt.horizon:=p_payload->>'horizon'; END IF;
 IF old.user_id IS NOT NULL AND to_jsonb(old)-'updated_at'=to_jsonb(nxt)-'updated_at' THEN RETURN; END IF;
 nxt.updated_at:=now();
 INSERT INTO public.money_profiles SELECT nxt.*
 ON CONFLICT(user_id) DO UPDATE SET dependents_profile=excluded.dependents_profile,manual_monthly_expense=excluded.manual_monthly_expense,
  has_high_interest_debt=excluded.has_high_interest_debt,custom_multiplier=excluded.custom_multiplier,manual_ef_target=excluded.manual_ef_target,
  risk_profile=excluded.risk_profile,horizon=excluded.horizon,updated_at=excluded.updated_at;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 VALUES(u,'save_money_profile',u,CASE WHEN old.user_id IS NULL THEN NULL ELSE to_jsonb(old) END,to_jsonb(nxt));
END $$;

-- ============ account purpose (Pro; anyone may return an account to automatic) ============
CREATE OR REPLACE FUNCTION public.set_account_purpose(p_account_id uuid,p_purpose text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; old text;
BEGIN
 u:=private.lock_member();
 IF NOT EXISTS(SELECT 1 FROM public.accounts WHERE id=p_account_id AND user_id=u) THEN RAISE EXCEPTION 'MAYLIS: Account not found.'; END IF;
 IF p_purpose IS NOT NULL AND p_purpose NOT IN ('operasional','darurat','tabungan','investasi') THEN RAISE EXCEPTION 'MAYLIS: Invalid account purpose.'; END IF;
 SELECT purpose INTO old FROM public.account_purposes WHERE user_id=u AND account_id=p_account_id;
 IF old IS NOT DISTINCT FROM p_purpose THEN RETURN; END IF;
 IF p_purpose IS NULL THEN
  DELETE FROM public.account_purposes WHERE user_id=u AND account_id=p_account_id;
 ELSE
  IF NOT private.is_pro(u) THEN RAISE EXCEPTION 'MAYLIS: Account purposes are a Lifetime Pro feature.'; END IF;
  INSERT INTO public.account_purposes(user_id,account_id,purpose) VALUES(u,p_account_id,p_purpose)
  ON CONFLICT(user_id,account_id) DO UPDATE SET purpose=excluded.purpose,updated_at=now();
 END IF;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 VALUES(u,'set_account_purpose',p_account_id,jsonb_build_object('purpose',old),jsonb_build_object('purpose',p_purpose));
END $$;

-- ============ read-only aggregates ============
-- Outflow = expense principal + every fee (transaction, bank admin, transfer), which equals
-- dashboard_summary's spending + fees. Transfer principal, interest tax, openings and
-- corrections are not outflow. Months are complete Jakarta calendar months.
-- Automatic admin-fee postings do not count as member activity.
CREATE OR REPLACE FUNCTION public.money_health_snapshot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); today date:=public.book_today(); cur date; result jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 cur:=private.month_start(today);
 WITH tx AS (
  SELECT private.month_start(transaction_date) m,transaction_date d,type,amount,fee_amount,tax_amount,schedule_id
  FROM public.transactions WHERE user_id=u AND transaction_date<=today
 ),tr AS (
  SELECT private.month_start(transaction_date) m,transaction_date d,from_account_id,to_account_id,amount,fee_amount
  FROM public.transfers WHERE user_id=u AND transaction_date<=today
 ),months AS (
  SELECT (cur-make_interval(months=>g))::date m FROM generate_series(0,3) g
 ),stats AS (
  SELECT months.m,
   (SELECT coalesce(sum(amount-tax_amount),0) FROM tx WHERE tx.m=months.m AND type IN ('income','interest')) income,
   (SELECT coalesce(sum(fee_amount+CASE WHEN type IN ('expense','fee') THEN amount ELSE 0 END),0) FROM tx WHERE tx.m=months.m)
    +(SELECT coalesce(sum(fee_amount),0) FROM tr WHERE tr.m=months.m) outflow,
   (SELECT count(*) FROM tx WHERE tx.m=months.m AND type='expense')::integer expense_entries,
   (SELECT coalesce(sum(-amount),0) FROM public.balance_adjustments b WHERE b.user_id=u AND b.amount<0 AND private.month_start(b.transaction_date)=months.m AND b.transaction_date<=today) negative_adjustments
  FROM months
 ),held AS (
  SELECT coalesce(p.purpose,'auto') purpose,b.balance,b.is_active
  FROM public.account_balances b LEFT JOIN public.account_purposes p ON p.user_id=b.user_id AND p.account_id=b.account_id
  WHERE b.user_id=u
 )
 SELECT jsonb_build_object(
  'as_of',today,
  'first_entry_date',least((SELECT min(d) FROM tx WHERE schedule_id IS NULL),(SELECT min(d) FROM tr)),
  'last_activity_date',greatest((SELECT max(d) FROM tx WHERE schedule_id IS NULL),(SELECT max(d) FROM tr),
    (SELECT max(reconciled_date) FROM public.account_reconciliations WHERE user_id=u)),
  'months',(SELECT jsonb_agg(jsonb_build_object('month',m,'income',income::text,'outflow',outflow::text,
     'expense_entries',expense_entries,'negative_adjustments',negative_adjustments::text) ORDER BY m) FROM stats WHERE m<cur),
  'current_month',jsonb_build_object('month',cur,
    'outflow',(SELECT outflow::text FROM stats WHERE m=cur),
    -- Net principal moved into investment accounts this month.
    'invested',(SELECT greatest(coalesce(sum(CASE
        WHEN coalesce(t.purpose,'')='investasi' AND coalesce(f.purpose,'')<>'investasi' THEN tr.amount
        WHEN coalesce(f.purpose,'')='investasi' AND coalesce(t.purpose,'')<>'investasi' THEN -tr.amount
        ELSE 0 END),0),0)::text
      FROM tr
      LEFT JOIN public.account_purposes f ON f.user_id=u AND f.account_id=tr.from_account_id
      LEFT JOIN public.account_purposes t ON t.user_id=u AND t.account_id=tr.to_account_id
      WHERE tr.m=cur)),
  'balances',(SELECT jsonb_build_object(
    'auto',coalesce(sum(balance) FILTER(WHERE purpose='auto'),0)::text,
    'operasional',coalesce(sum(balance) FILTER(WHERE purpose='operasional'),0)::text,
    'darurat',coalesce(sum(balance) FILTER(WHERE purpose='darurat'),0)::text,
    'tabungan',coalesce(sum(balance) FILTER(WHERE purpose='tabungan'),0)::text,
    'investasi',coalesce(sum(balance) FILTER(WHERE purpose='investasi'),0)::text) FROM held),
  -- Read independently of the buckets above; the client rejects a mismatch.
  'total_money',(SELECT coalesce(sum(delta),0)::text FROM public.account_movements WHERE user_id=u AND effective_date<=today),
  'archived_money',(SELECT coalesce(sum(balance) FILTER(WHERE NOT is_active),0)::text FROM held),
  'account_count',(SELECT count(*)::integer FROM held),
  'purposes',(SELECT coalesce(jsonb_object_agg(account_id,purpose),'{}'::jsonb) FROM public.account_purposes WHERE user_id=u),
  'profile',(SELECT jsonb_build_object('dependents_profile',dependents_profile,'manual_monthly_expense',manual_monthly_expense::text,
     'has_high_interest_debt',has_high_interest_debt,'custom_multiplier',custom_multiplier,'manual_ef_target',manual_ef_target::text,
     'risk_profile',risk_profile,'horizon',horizon) FROM public.money_profiles WHERE user_id=u)
 ) INTO result;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.save_money_profile(jsonb),public.set_account_purpose(uuid,text),public.money_health_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_money_profile(jsonb),public.set_account_purpose(uuid,text),public.money_health_snapshot() TO authenticated;
COMMIT;
