-- Phase 1: one wealth scope (all owned accounts), independently derived endpoints,
-- explicit opening additions/corrections, Jakarta booking dates, cursor history.
BEGIN;
DROP VIEW public.account_balances;
CREATE VIEW public.account_balances WITH(security_invoker=true) AS
SELECT a.id account_id,a.user_id,a.name,a.institution_name,a.type,a.is_active,a.initial_balance,a.interest_enabled,a.interest_rate,a.admin_fee,a.notes,a.created_at,
 coalesce(t.income,0) income_total,coalesce(t.expense,0) expense_total,coalesce(t.interest,0) interest_total,coalesce(t.fees,0) fee_total,
 coalesce(i.amount,0) transfer_in_total,coalesce(o.amount,0) transfer_out_total,coalesce(o.fee,0) transfer_fee_total,
 coalesce(m.balance,0) balance,a.opening_date,a.opening_date_assumed,a.history_locked,coalesce(adj.amount,0) adjustment_total
FROM public.accounts a
LEFT JOIN LATERAL(SELECT sum(amount) FILTER(WHERE type='income') income,sum(amount) FILTER(WHERE type='expense') expense,sum(amount) FILTER(WHERE type='interest') interest,sum(fee_amount+CASE WHEN type='fee' THEN amount ELSE 0 END) fees FROM public.transactions WHERE user_id=a.user_id AND account_id=a.id AND transaction_date<=public.book_today()) t ON true
LEFT JOIN LATERAL(SELECT sum(amount) amount FROM public.transfers WHERE user_id=a.user_id AND to_account_id=a.id AND transaction_date<=public.book_today()) i ON true
LEFT JOIN LATERAL(SELECT sum(amount) amount,sum(fee_amount) fee FROM public.transfers WHERE user_id=a.user_id AND from_account_id=a.id AND transaction_date<=public.book_today()) o ON true
LEFT JOIN LATERAL(SELECT sum(amount) amount FROM public.balance_adjustments WHERE user_id=a.user_id AND account_id=a.id AND transaction_date<=public.book_today()) adj ON true
LEFT JOIN LATERAL(SELECT sum(delta) balance FROM public.account_movements WHERE user_id=a.user_id AND account_id=a.id AND effective_date<=public.book_today()) m ON true;
REVOKE ALL ON public.account_balances FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.account_balances TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dashboard_summary(p_from date,p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); until_date date:=least(p_to,public.book_today()); result jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_from<'1900-01-01' OR p_from>until_date THEN RAISE EXCEPTION 'MAYLIS: Choose a valid date range through today.'; END IF;
 WITH acc AS (SELECT * FROM public.accounts WHERE user_id=u),
 tx AS (SELECT t.* FROM public.transactions t JOIN acc a ON a.id=t.account_id AND a.user_id=t.user_id WHERE t.user_id=u AND t.transaction_date BETWEEN p_from AND until_date),
 tr AS (SELECT t.* FROM public.transfers t JOIN acc a ON a.id=t.from_account_id AND a.user_id=t.user_id JOIN acc b ON b.id=t.to_account_id AND b.user_id=t.user_id WHERE t.user_id=u AND t.transaction_date BETWEEN p_from AND until_date),
 endpoints AS(SELECT coalesce(sum(delta) FILTER(WHERE effective_date<p_from),0) starting,coalesce(sum(delta) FILTER(WHERE effective_date<=until_date),0) ending,coalesce(sum(delta) FILTER(WHERE effective_date<=public.book_today()),0) current FROM public.account_movements WHERE user_id=u),
 flows AS(SELECT coalesce(sum(amount) FILTER(WHERE type='income'),0) income,coalesce(sum(amount) FILTER(WHERE type='expense'),0) spending,coalesce(sum(amount) FILTER(WHERE type='interest'),0) interest,coalesce(sum(amount) FILTER(WHERE type='fee'),0) bank_fees,coalesce(sum(fee_amount),0) transaction_fees FROM tx),
 other AS(SELECT coalesce((SELECT sum(fee_amount) FROM tr),0) transfer_fees,coalesce((SELECT sum(initial_balance) FROM acc WHERE opening_date BETWEEN p_from AND until_date),0) opening_additions,coalesce((SELECT sum(amount) FROM public.balance_adjustments WHERE user_id=u AND transaction_date BETWEEN p_from AND until_date),0) adjustments),
 sums AS(SELECT *,income+interest-spending-bank_fees-transaction_fees-transfer_fees operating_change FROM endpoints,flows,other)
 SELECT jsonb_build_object('from',p_from,'to',until_date,'as_of',public.book_today(),'total_money',current::text,'starting_money',starting::text,'ending_money',ending::text,
 'income',income::text,'spending',spending::text,'interest',interest::text,'fees',(bank_fees+transaction_fees+transfer_fees)::text,
 'fee_breakdown',jsonb_build_object('bank_fees',bank_fees::text,'transaction_fees',transaction_fees::text,'transfer_fees',transfer_fees::text),
 'opening_additions',opening_additions::text,'adjustments',adjustments::text,'operating_change',operating_change::text,'net_change',(operating_change+opening_additions+adjustments)::text,
 'reconciliation_gap',(ending-starting-operating_change-opening_additions-adjustments)::text,
 'transfers_total',coalesce((SELECT sum(amount) FROM tr),0)::text,
 'cash_out',coalesce((SELECT sum(t.amount) FROM tr t JOIN acc a ON a.id=t.from_account_id JOIN acc b ON b.id=t.to_account_id WHERE a.type<>'cash' AND b.type='cash'),0)::text,
 'cash_in',coalesce((SELECT sum(t.amount) FROM tr t JOIN acc a ON a.id=t.from_account_id JOIN acc b ON b.id=t.to_account_id WHERE a.type='cash' AND b.type<>'cash'),0)::text,
 'spending_by_category',coalesce((SELECT jsonb_agg(jsonb_build_object('category_id',category_id,'name',name,'total',total::text) ORDER BY total DESC,name) FROM(SELECT t.category_id,coalesce(c.name,'Uncategorized') name,sum(t.amount) total FROM tx t LEFT JOIN public.categories c ON c.id=t.category_id AND (c.user_id=u OR c.user_id IS NULL) WHERE t.type='expense' GROUP BY t.category_id,c.name) x),'[]'::jsonb),
 'spending_by_day',coalesce((SELECT jsonb_agg(jsonb_build_object('date',transaction_date,'total',total::text) ORDER BY transaction_date) FROM(SELECT transaction_date,sum(amount) total FROM tx WHERE type='expense' GROUP BY transaction_date) x),'[]'::jsonb),
 'interest_by_account',coalesce((SELECT jsonb_agg(jsonb_build_object('account_id',account_id,'name',name,'total',total::text) ORDER BY total DESC) FROM(SELECT t.account_id,a.name,sum(t.amount) total FROM tx t JOIN acc a ON a.id=t.account_id WHERE t.type='interest' GROUP BY t.account_id,a.name) x),'[]'::jsonb)) INTO result FROM sums;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.dashboard_summary(date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dashboard_summary(date,date) TO authenticated;

CREATE VIEW public.ledger_entries WITH(security_invoker=true) AS
 SELECT t.user_id,t.id,'transaction'::text kind,t.transaction_date date,t.created_at,t.description,t.amount,t.fee_amount fee,t.type flavor,t.type transaction_type,t.account_id,t.category_id,NULL::uuid from_account_id,NULL::uuid to_account_id,
 concat_ws(' ',t.description,a.name,c.name,t.type) search_text
 FROM public.transactions t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.account_id) LEFT JOIN public.categories c ON c.id=t.category_id AND(c.user_id=t.user_id OR c.user_id IS NULL)
 UNION ALL
 SELECT t.user_id,t.id,'transfer',t.transaction_date,t.created_at,t.description,t.amount,t.fee_amount,
 CASE WHEN a.type<>'cash' AND b.type='cash' THEN 'withdrawal' WHEN a.type='cash' AND b.type<>'cash' THEN 'deposit' ELSE 'transfer' END,NULL,NULL,NULL,t.from_account_id,t.to_account_id,
 concat_ws(' ',t.description,a.name,b.name,'transfer',CASE WHEN a.type<>'cash' AND b.type='cash' THEN 'withdrawal' WHEN a.type='cash' AND b.type<>'cash' THEN 'deposit' ELSE '' END)
 FROM public.transfers t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.from_account_id) JOIN public.accounts b ON(b.user_id,b.id)=(t.user_id,t.to_account_id)
 UNION ALL
 SELECT t.user_id,t.id,'adjustment',t.transaction_date,t.created_at,t.description,t.amount,0::numeric,'adjustment',NULL,t.account_id,NULL,NULL,NULL,concat_ws(' ',t.description,a.name,'balance correction')
 FROM public.balance_adjustments t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.account_id);
REVOKE ALL ON public.ledger_entries FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.ledger_entries TO authenticated,service_role;
CREATE INDEX transactions_cursor ON public.transactions(user_id,transaction_date DESC,created_at DESC,id DESC);
CREATE INDEX transfers_cursor ON public.transfers(user_id,transaction_date DESC,created_at DESC,id DESC);
CREATE INDEX adjustments_cursor ON public.balance_adjustments(user_id,transaction_date DESC,created_at DESC,id DESC);
CREATE FUNCTION public.ledger_page(p_limit integer DEFAULT 25,p_cursor jsonb DEFAULT NULL,p_account_id uuid DEFAULT NULL,p_type text DEFAULT 'all',p_category_id uuid DEFAULT NULL,p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_search text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); result jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_type IS NULL OR p_type NOT IN('all','income','expense','interest','fee','transfer','withdrawal','deposit','adjustment') OR length(coalesce(p_search,''))>120 OR p_from>p_to THEN RAISE EXCEPTION 'MAYLIS: Invalid history filters.'; END IF;
 IF p_cursor IS NOT NULL AND (jsonb_typeof(p_cursor)<>'object' OR NOT(p_cursor ?& ARRAY['date','createdAt','id','kind']) OR EXISTS(SELECT 1 FROM jsonb_each(p_cursor) WHERE value='null'::jsonb) OR coalesce(p_cursor->>'kind','') NOT IN('transaction','transfer','adjustment')) THEN RAISE EXCEPTION 'MAYLIS: Invalid history cursor. Refresh history.'; END IF;
 WITH candidates AS(
 SELECT * FROM public.ledger_entries e WHERE e.user_id=u
 AND(p_account_id IS NULL OR p_account_id IN(e.account_id,e.from_account_id,e.to_account_id))
 AND(p_type='all' OR (p_type='transfer' AND e.kind='transfer') OR e.flavor=p_type)
 AND(p_category_id IS NULL OR e.category_id=p_category_id)
 AND(p_from IS NULL OR e.date>=p_from) AND(p_to IS NULL OR e.date<=p_to)
 AND(coalesce(btrim(p_search),'')='' OR strpos(lower(e.search_text),lower(btrim(p_search)))>0)
 AND(p_cursor IS NULL OR(e.date,e.created_at,e.id,e.kind)<((p_cursor->>'date')::date,(p_cursor->>'createdAt')::timestamptz,(p_cursor->>'id')::uuid,p_cursor->>'kind'))
 ORDER BY e.date DESC,e.created_at DESC,e.id DESC,e.kind DESC LIMIT p_limit+1
 ),page AS(SELECT * FROM candidates ORDER BY date DESC,created_at DESC,id DESC,kind DESC LIMIT p_limit)
 SELECT jsonb_build_object('entries',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'kind',kind,'date',date,'createdAt',created_at,'description',description,'amount',amount::text,'fee',fee::text,'flavor',flavor,'transactionType',transaction_type,'accountId',account_id,'categoryId',category_id,'fromAccountId',from_account_id,'toAccountId',to_account_id)) ORDER BY date DESC,created_at DESC,id DESC,kind DESC) FROM page),'[]'::jsonb),
 'next_cursor',CASE WHEN(SELECT count(*) FROM candidates)>p_limit THEN(SELECT jsonb_build_object('date',date,'createdAt',created_at,'id',id,'kind',kind) FROM page ORDER BY date,created_at,id,kind LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.ledger_page(integer,jsonb,uuid,text,uuid,date,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ledger_page(integer,jsonb,uuid,text,uuid,date,date,text) TO authenticated;
COMMIT;
