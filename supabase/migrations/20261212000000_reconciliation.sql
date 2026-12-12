-- Step 2: reconcile with the real m-banking balance, and report bank-cost leaks.
--  * public.reconcile_account() compares the balance the member reads in their bank
--    app with the ledger. The SERVER computes the gap; a non-zero gap becomes one
--    permanent, dated balance_adjustments row (a correction, never income/spending).
--  * account_reconciliations is an append-only history of every check, including
--    exact matches. A zero gap is not bank proof: the member typed the figure.
--  * account_reconciliation_status exposes the latest check per account for badges.
--  * public.fee_leak_report() sums what banks cost per bank and channel and projects
--    a yearly figure. It reads base tables independently of dashboard_summary so the
--    two can be tested against each other.
-- Nothing here changes an earlier migration or an existing view.
BEGIN;

-- ============ append-only reconciliation history ============
CREATE TABLE public.account_reconciliations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 account_id uuid NOT NULL,
 reconciled_date date NOT NULL CHECK(reconciled_date>='1900-01-01'),
 statement_balance numeric(15,2) NOT NULL CHECK(statement_balance>=0 AND statement_balance<=999999999999.99 AND statement_balance::text<>'NaN'),
 computed_balance numeric(15,2) NOT NULL CHECK(abs(computed_balance)<=999999999999.99 AND computed_balance::text<>'NaN'),
 delta numeric(15,2) NOT NULL CHECK(abs(delta)<=999999999999.99 AND delta::text<>'NaN'),
 adjustment_id uuid REFERENCES public.balance_adjustments(id),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(delta=statement_balance-computed_balance),
 CHECK((delta=0)=(adjustment_id IS NULL)),
 FOREIGN KEY(user_id,account_id) REFERENCES public.accounts(user_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX reconciliations_adjustment ON public.account_reconciliations(adjustment_id) WHERE adjustment_id IS NOT NULL;
CREATE INDEX reconciliations_account ON public.account_reconciliations(user_id,account_id,created_at DESC,id DESC);
ALTER TABLE public.account_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_reconciliations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.account_reconciliations TO authenticated,service_role;
CREATE POLICY member_read ON public.account_reconciliations FOR SELECT TO authenticated USING(user_id=auth.uid() AND (SELECT private.has_access()));

-- ============ latest check per account (badge source) ============
-- "Latest" is the most recent reconciled DATE: it says how far the checked balance reaches.
-- balance_drifted: the ledger balance at the last reconciled date no longer equals
-- the figure the member entered, because an older entry was added or edited since.
CREATE VIEW public.account_reconciliation_status WITH(security_invoker=true) AS
SELECT a.id account_id,a.user_id,
 r.reconciled_date last_reconciled_date,r.created_at last_reconciled_at,
 r.statement_balance last_statement_balance,r.delta last_delta,
 coalesce(c.n,0) reconciliation_count,
 CASE WHEN r.id IS NULL THEN false ELSE coalesce(m.balance,0)<>r.statement_balance END balance_drifted
FROM public.accounts a
LEFT JOIN LATERAL(SELECT x.id,x.reconciled_date,x.created_at,x.statement_balance,x.delta FROM public.account_reconciliations x WHERE x.user_id=a.user_id AND x.account_id=a.id ORDER BY x.reconciled_date DESC,x.created_at DESC,x.id DESC LIMIT 1) r ON true
LEFT JOIN LATERAL(SELECT count(*)::integer n FROM public.account_reconciliations x WHERE x.user_id=a.user_id AND x.account_id=a.id) c ON true
LEFT JOIN LATERAL(SELECT sum(mv.delta) balance FROM public.account_movements mv WHERE mv.user_id=a.user_id AND mv.account_id=a.id AND mv.effective_date<=r.reconciled_date) m ON true;
REVOKE ALL ON public.account_reconciliation_status FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.account_reconciliation_status TO authenticated,service_role;

-- ============ server-side balance preview ============
-- The browser shows this figure next to what the member types; it never computes it.
CREATE FUNCTION public.account_balance_as_of(p_account_id uuid,p_date date) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 IF p_date IS NULL OR NOT isfinite(p_date) OR p_date<'1900-01-01' OR p_date>public.book_today() THEN RAISE EXCEPTION 'MAYLIS: Use a booked date from 1900 through today (Jakarta time). Future entries are not supported.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.accounts WHERE id=p_account_id AND user_id=u) THEN RAISE EXCEPTION 'MAYLIS: Account not found.'; END IF;
 RETURN (SELECT coalesce(sum(delta),0) FROM public.account_movements WHERE user_id=u AND account_id=p_account_id AND effective_date<=p_date)::text;
END $$;

-- ============ reconcile against the real m-banking balance ============
-- p_statement_balance is the end-of-day balance on p_date (the ledger has no
-- intraday order). p_expected_computed, when given, must equal the server's figure,
-- so a preview that went stale because of another entry is rejected, not applied.
CREATE FUNCTION public.reconcile_account(p_account_id uuid,p_date date,p_statement_balance numeric,p_note text,p_request_id uuid,p_expected_computed numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; payload jsonb; result uuid; computed numeric; gap numeric; adj uuid; note text; rec public.account_reconciliations%ROWTYPE; existing public.account_reconciliations%ROWTYPE;
BEGIN
 u:=private.lock_member();
 note:=nullif(btrim(p_note),'');
 payload:=jsonb_build_object('accountId',p_account_id,'date',p_date,'statementBalance',to_jsonb(p_statement_balance),'note',coalesce(note,''),'expectedComputed',to_jsonb(p_expected_computed));
 result:=private.replay_request(u,p_request_id,'reconcile_account',payload);
 IF result IS NOT NULL THEN
  SELECT * INTO existing FROM public.account_reconciliations WHERE id=result AND user_id=u;
  RETURN jsonb_build_object('id',existing.id,'accountId',existing.account_id,'date',existing.reconciled_date,'statementBalance',existing.statement_balance::text,'computedBalance',existing.computed_balance::text,'delta',existing.delta::text,'adjustmentId',existing.adjustment_id);
 END IF;
 PERFORM private.assert_money(p_statement_balance);
 PERFORM private.assert_date(p_date);
 IF length(coalesce(note,''))>200 THEN RAISE EXCEPTION 'MAYLIS: Keep the note under 200 characters.'; END IF;
 PERFORM private.check_account(u,p_account_id,p_date);
 SELECT coalesce(sum(delta),0) INTO computed FROM public.account_movements WHERE user_id=u AND account_id=p_account_id AND effective_date<=p_date;
 IF p_expected_computed IS NOT NULL THEN
  PERFORM private.assert_money(p_expected_computed,true,true);
  IF p_expected_computed<>computed THEN RAISE EXCEPTION 'MAYLIS: The Maylis balance changed since you opened this check. Reload and try again.'; END IF;
 END IF;
 gap:=p_statement_balance-computed;
 result:=gen_random_uuid();
 IF gap<>0 THEN
  adj:=gen_random_uuid();
  INSERT INTO public.balance_adjustments(id,user_id,account_id,amount,transaction_date,description)
  VALUES(adj,u,p_account_id,gap,p_date,left('Rekonsiliasi saldo m-banking per '||p_date::text||coalesce(': '||note,''),500));
 END IF;
 UPDATE public.accounts SET history_locked=true WHERE user_id=u AND id=p_account_id;
 PERFORM private.assert_history(u,ARRAY[p_account_id]);
 INSERT INTO public.account_reconciliations(id,user_id,account_id,reconciled_date,statement_balance,computed_balance,delta,adjustment_id,note)
 VALUES(result,u,p_account_id,p_date,p_statement_balance,computed,gap,adj,note) RETURNING * INTO rec;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state) VALUES(u,'reconcile_account',result,NULL,to_jsonb(rec));
 INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,'reconcile_account',payload,result);
 RETURN jsonb_build_object('id',rec.id,'accountId',rec.account_id,'date',rec.reconciled_date,'statementBalance',rec.statement_balance::text,'computedBalance',rec.computed_balance::text,'delta',rec.delta::text,'adjustmentId',rec.adjustment_id);
END $$;

-- ============ bank-cost leak report ============
-- Costs come from three places: monthly/manual bank-fee transactions ('admin'),
-- fees added to a transaction ('transaction'), and transfer fees by channel,
-- charged to the account that paid them. Withholding tax on interest is reported
-- separately and never counted as a bank cost. Archived accounts stay included.
-- Projection: average of up to the last 3 complete months, counted only from the
-- month after the account opened; with no complete month it extrapolates the
-- month so far and says so (basis = 'month_to_date').
CREATE FUNCTION public.fee_leak_report(p_from date,p_through date,p_account_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); today date:=public.book_today(); until_date date; cur_month date; first_open date; win_start date; n_full integer; basis text; monthly numeric; result jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 until_date:=least(p_through,today);
 IF p_from IS NULL OR p_through IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_through) OR p_from<'1900-01-01' OR p_from>until_date THEN RAISE EXCEPTION 'MAYLIS: Choose a valid date range through today.'; END IF;
 IF p_account_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.accounts WHERE id=p_account_id AND user_id=u) THEN RAISE EXCEPTION 'MAYLIS: Account not found.'; END IF;
 SELECT min(private.month_start(opening_date)) INTO first_open FROM public.accounts WHERE user_id=u AND (p_account_id IS NULL OR id=p_account_id);
 cur_month:=private.month_start(until_date);
 win_start:=greatest((cur_month-interval '3 months')::date,coalesce((first_open+interval '1 month')::date,cur_month));
 n_full:=CASE WHEN win_start>=cur_month THEN 0 ELSE (extract(year FROM age(cur_month,win_start))*12+extract(month FROM age(cur_month,win_start)))::integer END;
 basis:=CASE WHEN n_full>=1 THEN 'average_'||n_full||'m' ELSE 'month_to_date' END;
 WITH acc AS(
  SELECT id,CASE WHEN nullif(btrim(institution_name),'') IS NULL THEN name ELSE btrim(institution_name) END label
  FROM public.accounts WHERE user_id=u AND (p_account_id IS NULL OR id=p_account_id)
 ),raw AS(
  SELECT t.account_id,t.transaction_date d,'admin'::text kind,t.amount FROM public.transactions t WHERE t.user_id=u AND t.type='fee'
  UNION ALL SELECT t.account_id,t.transaction_date,'transaction',t.fee_amount FROM public.transactions t WHERE t.user_id=u AND t.fee_amount>0
  UNION ALL SELECT coalesce(t.fee_account_id,t.from_account_id),t.transaction_date,coalesce(t.fee_kind,'other'),t.fee_amount FROM public.transfers t WHERE t.user_id=u AND t.fee_amount>0
 ),fees AS(
  SELECT a.id account_id,lower(a.label) bank_key,a.label,r.d,r.kind,r.amount FROM raw r JOIN acc a ON a.id=r.account_id WHERE r.d<=today
 ),inr AS(
  SELECT * FROM fees WHERE d BETWEEN p_from AND until_date
 ),grand AS(
  SELECT coalesce(sum(amount),0) total FROM inr
 ),banks AS(
  SELECT bank_key,min(label) label,sum(amount) total,to_jsonb(array_agg(DISTINCT account_id)) accounts FROM inr GROUP BY bank_key
 ),bank_kinds AS(
  SELECT bank_key,jsonb_object_agg(kind,total::text) kinds FROM(SELECT bank_key,kind,sum(amount) total FROM inr GROUP BY bank_key,kind) x GROUP BY bank_key
 ),kinds AS(
  SELECT kind,sum(amount) total FROM inr GROUP BY kind
 ),proj AS(
  SELECT coalesce(sum(amount) FILTER(WHERE d>=cur_month AND d<=until_date),0) mtd,
   coalesce(sum(amount) FILTER(WHERE d>=win_start AND d<cur_month),0) full_total FROM fees
 )
 SELECT jsonb_build_object('from',p_from,'to',until_date,'as_of',today,'account_id',p_account_id,
  'total',g.total::text,
  'interest_tax',(SELECT coalesce(sum(t.tax_amount),0) FROM public.transactions t WHERE t.user_id=u AND t.transaction_date BETWEEN p_from AND until_date AND (p_account_id IS NULL OR t.account_id=p_account_id))::text,
  'by_bank',coalesce((SELECT jsonb_agg(jsonb_build_object('bank',b.label,'total',b.total::text,'share_bp',coalesce(round(b.total*10000/nullif(g.total,0)),0)::integer,'by_kind',k.kinds,'account_ids',b.accounts) ORDER BY b.total DESC,b.label) FROM banks b JOIN bank_kinds k USING(bank_key)),'[]'::jsonb),
  'by_kind',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',x.kind,'total',x.total::text,'share_bp',coalesce(round(x.total*10000/nullif(g.total,0)),0)::integer) ORDER BY x.total DESC,x.kind) FROM kinds x),'[]'::jsonb)),
  CASE WHEN n_full>=1 THEN p.full_total/n_full ELSE p.mtd*extract(day FROM ((cur_month+interval '1 month')::date-1))/greatest(extract(day FROM until_date),1) END
 INTO result,monthly FROM grand g,proj p;
 RETURN result||jsonb_build_object('projection',jsonb_build_object('basis',basis,'months_used',n_full,'monthly',round(monthly,2)::text,'annual',round(monthly*12,2)::text));
END $$;

-- ============ execution grants ============
REVOKE ALL ON FUNCTION public.account_balance_as_of(uuid,date),public.reconcile_account(uuid,date,numeric,text,uuid,numeric),public.fee_leak_report(date,date,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.account_balance_as_of(uuid,date),public.reconcile_account(uuid,date,numeric,text,uuid,numeric),public.fee_leak_report(date,date,uuid) TO authenticated;
COMMIT;
