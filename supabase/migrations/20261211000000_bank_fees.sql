-- Step 1: accurate Indonesian bank costs.
--  * Transfer fees stay on the transfer row (one atomic entry) and gain a channel
--    (fee_kind) plus an optional account that pays the fee (fee_account_id).
--  * Interest gains withholding tax (tax_amount), reported apart from bank fees.
--  * Monthly admin fees are configured per account (account_fee_schedules) and
--    booked idempotently by public.post_due_fees(): fee_postings holds one row per
--    schedule and month, so opening the app repeatedly never charges twice.
--  * A month can be marked free (skip_fee_posting). Deleting a booked fee also
--    marks its month skipped, so it is never booked again.
--  * Schedules never charge months before they start. A schedule whose charge day
--    has already passed this month starts next month, unless the member opts in.
BEGIN;

-- ============ transfers: fee channel and fee-paying account ============
ALTER TABLE public.transfers ADD COLUMN fee_kind text;
ALTER TABLE public.transfers ADD COLUMN fee_account_id uuid;
UPDATE public.transfers SET fee_kind='other' WHERE fee_amount>0;
ALTER TABLE public.transfers ADD CONSTRAINT transfers_fee_kind_valid
 CHECK(fee_kind IS NULL OR fee_kind IN('bi_fast','online','skn','rtgs','topup','atm','qris','other'));
ALTER TABLE public.transfers ADD CONSTRAINT transfers_fee_kind_required CHECK(fee_amount=0 OR fee_kind IS NOT NULL);
ALTER TABLE public.transfers ADD CONSTRAINT transfers_fee_account_needs_fee CHECK(fee_account_id IS NULL OR fee_amount>0);
ALTER TABLE public.transfers ADD CONSTRAINT transfers_fee_account_distinct CHECK(fee_account_id IS NULL OR fee_account_id<>from_account_id);
ALTER TABLE public.transfers ADD CONSTRAINT transfers_owned_fee_account
 FOREIGN KEY(user_id,fee_account_id) REFERENCES public.accounts(user_id,id) ON DELETE RESTRICT;
CREATE INDEX transfers_fee_account ON public.transfers(user_id,fee_account_id) WHERE fee_account_id IS NOT NULL;

-- ============ monthly fee schedules and their idempotency ledger ============
CREATE TABLE public.account_fee_schedules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 account_id uuid NOT NULL,
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 60),
 amount numeric(15,2) NOT NULL CHECK(amount>0 AND amount<=999999999999.99 AND amount::text<>'NaN'),
 day_of_month integer NOT NULL CHECK(day_of_month BETWEEN 1 AND 31),
 waive_min_balance numeric(15,2) CHECK(waive_min_balance IS NULL OR (waive_min_balance>=0 AND waive_min_balance<=999999999999.99 AND waive_min_balance::text<>'NaN')),
 effective_from date NOT NULL CHECK(extract(day FROM effective_from)=1),
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,id),
 FOREIGN KEY(user_id,account_id) REFERENCES public.accounts(user_id,id) ON DELETE CASCADE
);
CREATE INDEX fee_schedules_account ON public.account_fee_schedules(user_id,account_id);

ALTER TABLE public.transactions ADD COLUMN tax_amount numeric(15,2) NOT NULL DEFAULT 0;
ALTER TABLE public.transactions ADD COLUMN schedule_id uuid REFERENCES public.account_fee_schedules(id) ON DELETE SET NULL;
ALTER TABLE public.transactions ADD COLUMN schedule_period date;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_tax_valid
 CHECK(tax_amount>=0 AND tax_amount<=999999999999.99 AND tax_amount::text<>'NaN' AND (tax_amount=0 OR type='interest'));
CREATE UNIQUE INDEX transactions_schedule_period ON public.transactions(schedule_id,schedule_period) WHERE schedule_id IS NOT NULL;

CREATE TABLE public.fee_postings (
 schedule_id uuid NOT NULL,
 user_id uuid NOT NULL,
 period date NOT NULL CHECK(extract(day FROM period)=1),
 status text NOT NULL CHECK(status IN('posted','skipped','waived')),
 transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(schedule_id,period),
 FOREIGN KEY(user_id,schedule_id) REFERENCES public.account_fee_schedules(user_id,id) ON DELETE CASCADE,
 CHECK(status='posted' OR transaction_id IS NULL)
);
CREATE INDEX fee_postings_user ON public.fee_postings(user_id,period);
CREATE INDEX fee_postings_transaction ON public.fee_postings(transaction_id) WHERE transaction_id IS NOT NULL;

ALTER TABLE public.account_fee_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_postings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_fee_schedules,public.fee_postings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.account_fee_schedules,public.fee_postings TO authenticated,service_role;
CREATE POLICY member_read ON public.account_fee_schedules FOR SELECT TO authenticated USING(user_id=auth.uid() AND (SELECT private.has_access()));
CREATE POLICY member_read ON public.fee_postings FOR SELECT TO authenticated USING(user_id=auth.uid() AND (SELECT private.has_access()));

-- ============ date helpers ============
CREATE FUNCTION private.month_start(d date) RETURNS date LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT d-(extract(day FROM d)::integer-1)
$$;
-- Charge day inside month p (p is the first of a month); 31 means the last day.
CREATE FUNCTION private.fee_due_date(p date,dom integer) RETURNS date LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT p+(least(dom,extract(day FROM ((p+interval '1 month')::date-1))::integer)-1)
$$;
-- First month a schedule may charge: this month if its charge day is still ahead
-- (or the member opts in), otherwise next month. Never an earlier month.
CREATE FUNCTION private.fee_default_start(dom integer,this_month boolean) RETURNS date LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN this_month OR private.fee_due_date(private.month_start(public.book_today()),dom)>public.book_today()
  THEN private.month_start(public.book_today())
  ELSE (private.month_start(public.book_today())+interval '1 month')::date END
$$;

-- ============ movement stream: tax and fee-paying account ============
CREATE OR REPLACE VIEW public.account_movements WITH(security_invoker=true) AS
 SELECT a.user_id,a.id account_id,a.id entry_id,'opening'::text kind,a.opening_date effective_date,a.initial_balance delta FROM public.accounts a
 UNION ALL SELECT t.user_id,t.account_id,t.id,'transaction',t.transaction_date,CASE WHEN t.type IN('income','interest') THEN t.amount ELSE -t.amount END-t.fee_amount-t.tax_amount FROM public.transactions t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.account_id)
 UNION ALL SELECT t.user_id,t.from_account_id,t.id,'transfer',t.transaction_date,-(t.amount+CASE WHEN t.fee_account_id IS NULL THEN t.fee_amount ELSE 0 END) FROM public.transfers t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.from_account_id)
 UNION ALL SELECT t.user_id,t.to_account_id,t.id,'transfer',t.transaction_date,t.amount FROM public.transfers t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.to_account_id)
 UNION ALL SELECT t.user_id,t.fee_account_id,t.id,'transfer',t.transaction_date,-t.fee_amount FROM public.transfers t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.fee_account_id)
 UNION ALL SELECT t.user_id,t.account_id,t.id,'adjustment',t.transaction_date,t.amount FROM public.balance_adjustments t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.account_id);

-- Transfer fees are attributed to the account that paid them; tax_total is new.
CREATE OR REPLACE VIEW public.account_balances WITH(security_invoker=true) AS
SELECT a.id account_id,a.user_id,a.name,a.institution_name,a.type,a.is_active,a.initial_balance,a.interest_enabled,a.interest_rate,a.admin_fee,a.notes,a.created_at,
 coalesce(t.income,0) income_total,coalesce(t.expense,0) expense_total,coalesce(t.interest,0) interest_total,coalesce(t.fees,0) fee_total,
 coalesce(i.amount,0) transfer_in_total,coalesce(o.amount,0) transfer_out_total,coalesce(fo.fee,0) transfer_fee_total,
 coalesce(m.balance,0) balance,a.opening_date,a.opening_date_assumed,a.history_locked,coalesce(adj.amount,0) adjustment_total,
 coalesce(t.tax,0) tax_total
FROM public.accounts a
LEFT JOIN LATERAL(SELECT sum(amount) FILTER(WHERE type='income') income,sum(amount) FILTER(WHERE type='expense') expense,sum(amount) FILTER(WHERE type='interest') interest,sum(fee_amount+CASE WHEN type='fee' THEN amount ELSE 0 END) fees,sum(tax_amount) tax FROM public.transactions WHERE user_id=a.user_id AND account_id=a.id AND transaction_date<=public.book_today()) t ON true
LEFT JOIN LATERAL(SELECT sum(amount) amount FROM public.transfers WHERE user_id=a.user_id AND to_account_id=a.id AND transaction_date<=public.book_today()) i ON true
LEFT JOIN LATERAL(SELECT sum(amount) amount FROM public.transfers WHERE user_id=a.user_id AND from_account_id=a.id AND transaction_date<=public.book_today()) o ON true
LEFT JOIN LATERAL(SELECT sum(fee_amount) fee FROM public.transfers WHERE user_id=a.user_id AND coalesce(fee_account_id,from_account_id)=a.id AND transaction_date<=public.book_today()) fo ON true
LEFT JOIN LATERAL(SELECT sum(amount) amount FROM public.balance_adjustments WHERE user_id=a.user_id AND account_id=a.id AND transaction_date<=public.book_today()) adj ON true
LEFT JOIN LATERAL(SELECT sum(delta) balance FROM public.account_movements WHERE user_id=a.user_id AND account_id=a.id AND effective_date<=public.book_today()) m ON true;

CREATE OR REPLACE VIEW public.ledger_entries WITH(security_invoker=true) AS
 SELECT t.user_id,t.id,'transaction'::text kind,t.transaction_date date,t.created_at,t.description,t.amount,t.fee_amount fee,t.type flavor,t.type transaction_type,t.account_id,t.category_id,NULL::uuid from_account_id,NULL::uuid to_account_id,
 concat_ws(' ',t.description,a.name,c.name,t.type) search_text,
 NULL::text fee_kind,NULL::uuid fee_account_id,t.tax_amount tax,t.schedule_id
 FROM public.transactions t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.account_id) LEFT JOIN public.categories c ON c.id=t.category_id AND(c.user_id=t.user_id OR c.user_id IS NULL)
 UNION ALL
 SELECT t.user_id,t.id,'transfer',t.transaction_date,t.created_at,t.description,t.amount,t.fee_amount,
 CASE WHEN a.type<>'cash' AND b.type='cash' THEN 'withdrawal' WHEN a.type='cash' AND b.type<>'cash' THEN 'deposit' ELSE 'transfer' END,NULL,NULL,NULL,t.from_account_id,t.to_account_id,
 concat_ws(' ',t.description,a.name,b.name,'transfer',CASE WHEN a.type<>'cash' AND b.type='cash' THEN 'withdrawal' WHEN a.type='cash' AND b.type<>'cash' THEN 'deposit' ELSE '' END),
 t.fee_kind,t.fee_account_id,NULL::numeric,NULL::uuid
 FROM public.transfers t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.from_account_id) JOIN public.accounts b ON(b.user_id,b.id)=(t.user_id,t.to_account_id)
 UNION ALL
 SELECT t.user_id,t.id,'adjustment',t.transaction_date,t.created_at,t.description,t.amount,0::numeric,'adjustment',NULL,t.account_id,NULL,NULL,NULL,concat_ws(' ',t.description,a.name,'balance correction'),
 NULL::text,NULL::uuid,NULL::numeric,NULL::uuid
 FROM public.balance_adjustments t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.account_id);

CREATE OR REPLACE FUNCTION public.ledger_page(p_limit integer DEFAULT 25,p_cursor jsonb DEFAULT NULL,p_account_id uuid DEFAULT NULL,p_type text DEFAULT 'all',p_category_id uuid DEFAULT NULL,p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_search text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); result jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_type IS NULL OR p_type NOT IN('all','income','expense','interest','fee','transfer','withdrawal','deposit','adjustment') OR length(coalesce(p_search,''))>120 OR p_from>p_to THEN RAISE EXCEPTION 'MAYLIS: Invalid history filters.'; END IF;
 IF p_cursor IS NOT NULL AND (jsonb_typeof(p_cursor)<>'object' OR NOT(p_cursor ?& ARRAY['date','createdAt','id','kind']) OR EXISTS(SELECT 1 FROM jsonb_each(p_cursor) WHERE value='null'::jsonb) OR coalesce(p_cursor->>'kind','') NOT IN('transaction','transfer','adjustment')) THEN RAISE EXCEPTION 'MAYLIS: Invalid history cursor. Refresh history.'; END IF;
 WITH candidates AS(
 SELECT * FROM public.ledger_entries e WHERE e.user_id=u
 AND(p_account_id IS NULL OR p_account_id IN(e.account_id,e.from_account_id,e.to_account_id,e.fee_account_id))
 AND(p_type='all' OR (p_type='transfer' AND e.kind='transfer') OR e.flavor=p_type)
 AND(p_category_id IS NULL OR e.category_id=p_category_id)
 AND(p_from IS NULL OR e.date>=p_from) AND(p_to IS NULL OR e.date<=p_to)
 AND(coalesce(btrim(p_search),'')='' OR strpos(lower(e.search_text),lower(btrim(p_search)))>0)
 AND(p_cursor IS NULL OR(e.date,e.created_at,e.id,e.kind)<((p_cursor->>'date')::date,(p_cursor->>'createdAt')::timestamptz,(p_cursor->>'id')::uuid,p_cursor->>'kind'))
 ORDER BY e.date DESC,e.created_at DESC,e.id DESC,e.kind DESC LIMIT p_limit+1
 ),page AS(SELECT * FROM candidates ORDER BY date DESC,created_at DESC,id DESC,kind DESC LIMIT p_limit)
 SELECT jsonb_build_object('entries',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'kind',kind,'date',date,'createdAt',created_at,'description',description,'amount',amount::text,'fee',fee::text,'flavor',flavor,'transactionType',transaction_type,'accountId',account_id,'categoryId',category_id,'fromAccountId',from_account_id,'toAccountId',to_account_id,'feeKind',fee_kind,'feeAccountId',fee_account_id,'tax',tax::text,'scheduleId',schedule_id)) ORDER BY date DESC,created_at DESC,id DESC,kind DESC) FROM page),'[]'::jsonb),
 'next_cursor',CASE WHEN(SELECT count(*) FROM candidates)>p_limit THEN(SELECT jsonb_build_object('date',date,'createdAt',created_at,'id',id,'kind',kind) FROM page ORDER BY date,created_at,id,kind LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END $$;

-- Withholding tax on interest is its own outflow, never a bank fee.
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
 flows AS(SELECT coalesce(sum(amount) FILTER(WHERE type='income'),0) income,coalesce(sum(amount) FILTER(WHERE type='expense'),0) spending,coalesce(sum(amount) FILTER(WHERE type='interest'),0) interest,coalesce(sum(amount) FILTER(WHERE type='fee'),0) bank_fees,coalesce(sum(fee_amount),0) transaction_fees,coalesce(sum(tax_amount),0) interest_tax FROM tx),
 other AS(SELECT coalesce((SELECT sum(fee_amount) FROM tr),0) transfer_fees,coalesce((SELECT sum(initial_balance) FROM acc WHERE opening_date BETWEEN p_from AND until_date),0) opening_additions,coalesce((SELECT sum(amount) FROM public.balance_adjustments WHERE user_id=u AND transaction_date BETWEEN p_from AND until_date),0) adjustments),
 sums AS(SELECT *,income+interest-spending-bank_fees-transaction_fees-transfer_fees-interest_tax operating_change FROM endpoints,flows,other)
 SELECT jsonb_build_object('from',p_from,'to',until_date,'as_of',public.book_today(),'total_money',current::text,'starting_money',starting::text,'ending_money',ending::text,
 'income',income::text,'spending',spending::text,'interest',interest::text,'interest_tax',interest_tax::text,'fees',(bank_fees+transaction_fees+transfer_fees)::text,
 'fee_breakdown',jsonb_build_object('bank_fees',bank_fees::text,'transaction_fees',transaction_fees::text,'transfer_fees',transfer_fees::text),
 'fee_by_kind',coalesce((SELECT jsonb_object_agg(k,total::text) FROM(SELECT coalesce(fee_kind,'other') k,sum(fee_amount) total FROM tr WHERE fee_amount>0 GROUP BY 1) x),'{}'::jsonb),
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

-- ============ row validation also covers the fee-paying account ============
CREATE OR REPLACE FUNCTION private.validate_ledger_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM private.assert_date(NEW.transaction_date);
 IF TG_TABLE_NAME='transactions' THEN
  PERFORM private.check_account(NEW.user_id,NEW.account_id,NEW.transaction_date,false);
  PERFORM private.check_category(NEW.user_id,NEW.category_id,NEW.type,false);
 ELSIF TG_TABLE_NAME='transfers' THEN
  PERFORM private.check_account(NEW.user_id,NEW.from_account_id,NEW.transaction_date,false);
  PERFORM private.check_account(NEW.user_id,NEW.to_account_id,NEW.transaction_date,false);
  IF NEW.fee_account_id IS NOT NULL THEN PERFORM private.check_account(NEW.user_id,NEW.fee_account_id,NEW.transaction_date,false); END IF;
 ELSE PERFORM private.check_account(NEW.user_id,NEW.account_id,NEW.transaction_date,false);
 END IF;
 RETURN NEW;
END $$;

-- ============ the single entry writer, extended ============
CREATE OR REPLACE FUNCTION public.mutate_entry(p_kind text,p_action text,p_payload jsonb DEFAULT '{}'::jsonb,p_id uuid DEFAULT NULL,p_request_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid; old jsonb; fresh jsonb; ids uuid[]:='{}'; a uuid; b uuid; c uuid; typ text; amount numeric; fee numeric; tax numeric:=0; fk text; fa uuid; d date; note text;
BEGIN
 u:=private.lock_member();
 IF p_kind IS NULL OR p_kind NOT IN('transaction','transfer','adjustment') OR p_action IS NULL OR p_action NOT IN('create','update','delete') OR p_payload IS NULL THEN RAISE EXCEPTION 'MAYLIS: Invalid entry request.'; END IF;
 IF p_kind='adjustment' AND p_action<>'create' THEN RAISE EXCEPTION 'MAYLIS: Corrections are permanent. Add a reversing correction with a reason.'; END IF;
 IF p_action='create' THEN
  result:=private.replay_request(u,p_request_id,p_kind,p_payload);IF result IS NOT NULL THEN RETURN result; END IF;
  result:=gen_random_uuid();
 ELSE
  result:=p_id;
  IF p_kind='transaction' THEN SELECT to_jsonb(t),ARRAY[t.account_id] INTO old,ids FROM public.transactions t WHERE id=p_id AND user_id=u;
  ELSE SELECT to_jsonb(t),ARRAY[t.from_account_id,t.to_account_id,t.fee_account_id] INTO old,ids FROM public.transfers t WHERE id=p_id AND user_id=u; END IF;
  IF old IS NULL THEN RAISE EXCEPTION 'MAYLIS: Entry not found. Refresh your history.'; END IF;
 END IF;
 IF p_action<>'delete' THEN
  amount:=(p_payload->>'amount')::numeric;fee:=coalesce((p_payload->>'fee')::numeric,0);d:=(p_payload->>'date')::date;note:=nullif(btrim(p_payload->>'description'),'');
  PERFORM private.assert_money(amount,false,p_kind='adjustment');PERFORM private.assert_money(fee);PERFORM private.assert_date(d);
  IF length(note)>500 THEN RAISE EXCEPTION 'MAYLIS: Keep the note under 500 characters.'; END IF;
  IF p_kind='transfer' THEN
   a:=(p_payload->>'fromAccountId')::uuid;b:=(p_payload->>'toAccountId')::uuid;
   IF a=b THEN RAISE EXCEPTION 'MAYLIS: Choose two different accounts.'; END IF;
   PERFORM private.check_account(u,a,d);PERFORM private.check_account(u,b,d);ids:=ids||ARRAY[a,b];
   -- Older clients send no channel: a charged fee defaults to 'other'.
   fk:=nullif(btrim(coalesce(p_payload->>'feeKind','')),'');
   fa:=nullif(btrim(coalesce(p_payload->>'feeAccountId','')),'')::uuid;
   IF fee=0 THEN fk:=NULL;fa:=NULL; ELSE fk:=coalesce(fk,'other'); END IF;
   IF fk IS NOT NULL AND fk NOT IN('bi_fast','online','skn','rtgs','topup','atm','qris','other') THEN RAISE EXCEPTION 'MAYLIS: Choose a valid fee type.'; END IF;
   IF fa=a THEN fa:=NULL; END IF;
   IF fa IS NOT NULL THEN PERFORM private.check_account(u,fa,d);ids:=ids||fa; END IF;
  ELSE
   a:=(p_payload->>'accountId')::uuid;PERFORM private.check_account(u,a,d);ids:=ids||a;
   IF p_kind='transaction' THEN
    typ:=p_payload->>'type';c:=(p_payload->>'categoryId')::uuid;
    IF typ IS NULL OR typ NOT IN('income','expense','interest','fee') THEN RAISE EXCEPTION 'MAYLIS: Invalid transaction type.'; END IF;
    PERFORM private.check_category(u,c,typ);
    tax:=coalesce((p_payload->>'tax')::numeric,0);PERFORM private.assert_money(tax);
    IF tax>0 AND typ<>'interest' THEN RAISE EXCEPTION 'MAYLIS: Only interest can carry withholding tax.'; END IF;
   ELSE IF length(coalesce(note,''))<3 OR fee<>0 THEN RAISE EXCEPTION 'MAYLIS: A correction needs a reason and has no fee.'; END IF; END IF;
  END IF;
 END IF;
 IF p_kind='transaction' THEN
  IF p_action='create' THEN INSERT INTO public.transactions(id,user_id,account_id,category_id,type,amount,fee_amount,tax_amount,transaction_date,description) VALUES(result,u,a,c,typ,amount,fee,tax,d,note);
  ELSIF p_action='update' THEN UPDATE public.transactions SET account_id=a,category_id=c,type=typ,amount=(p_payload->>'amount')::numeric,fee_amount=fee,tax_amount=tax,transaction_date=d,description=note WHERE id=result AND user_id=u;
  ELSE
   -- A deleted scheduled fee marks its month skipped so it is never booked again.
   UPDATE public.fee_postings SET status='skipped',transaction_id=NULL,updated_at=now() WHERE transaction_id=result AND user_id=u;
   DELETE FROM public.transactions WHERE id=result AND user_id=u;
  END IF;
  SELECT to_jsonb(t) INTO fresh FROM public.transactions t WHERE id=result AND user_id=u;
 ELSIF p_kind='transfer' THEN
  IF p_action='create' THEN INSERT INTO public.transfers(id,user_id,from_account_id,to_account_id,amount,fee_amount,fee_kind,fee_account_id,transaction_date,description) VALUES(result,u,a,b,amount,fee,fk,fa,d,note);
  ELSIF p_action='update' THEN UPDATE public.transfers SET from_account_id=a,to_account_id=b,amount=(p_payload->>'amount')::numeric,fee_amount=fee,fee_kind=fk,fee_account_id=fa,transaction_date=d,description=note WHERE id=result AND user_id=u;
  ELSE DELETE FROM public.transfers WHERE id=result AND user_id=u; END IF;
  SELECT to_jsonb(t) INTO fresh FROM public.transfers t WHERE id=result AND user_id=u;
 ELSE
  INSERT INTO public.balance_adjustments(id,user_id,account_id,amount,transaction_date,description) VALUES(result,u,a,amount,d,note);
  SELECT to_jsonb(t) INTO fresh FROM public.balance_adjustments t WHERE id=result AND user_id=u;
 END IF;
 ids:=array_remove(ids,NULL);
 UPDATE public.accounts SET history_locked=true WHERE user_id=u AND id=ANY(ids);
 PERFORM private.assert_history(u,ids);
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state) VALUES(u,p_action||'_'||p_kind,result,old,fresh);
 IF p_action='create' THEN INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,p_kind,p_payload,result); END IF;
 RETURN result;
END $$;

-- ============ fee schedule management ============
CREATE FUNCTION public.manage_fee_schedule(p_action text,p_payload jsonb DEFAULT '{}'::jsonb,p_id uuid DEFAULT NULL,p_request_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid; old public.account_fee_schedules%ROWTYPE; fresh jsonb; acct uuid; amt numeric; dom integer; waive numeric; lbl text; active boolean; this_month boolean; start date;
BEGIN
 u:=private.lock_member();
 IF p_action IS NULL OR p_action NOT IN('create','update','deactivate') OR p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN RAISE EXCEPTION 'MAYLIS: Invalid fee schedule request.'; END IF;
 this_month:=coalesce((p_payload->>'startThisMonth')::boolean,false);
 IF p_action='create' THEN
  result:=private.replay_request(u,p_request_id,'fee_schedule',p_payload);IF result IS NOT NULL THEN RETURN result; END IF;
  result:=gen_random_uuid();
  acct:=(p_payload->>'accountId')::uuid;
  PERFORM private.check_account(u,acct,public.book_today());
 ELSE
  SELECT * INTO old FROM public.account_fee_schedules WHERE id=p_id AND user_id=u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MAYLIS: Fee schedule not found.'; END IF;
  result:=p_id;acct:=old.account_id;
 END IF;
 IF p_action='deactivate' THEN
  UPDATE public.account_fee_schedules SET is_active=false,updated_at=now() WHERE id=result AND user_id=u;
 ELSE
  amt:=coalesce((p_payload->>'amount')::numeric,old.amount);
  dom:=coalesce((p_payload->>'dayOfMonth')::integer,old.day_of_month);
  waive:=CASE WHEN p_payload ? 'waiveMinBalance' THEN (p_payload->>'waiveMinBalance')::numeric ELSE old.waive_min_balance END;
  lbl:=btrim(coalesce(p_payload->>'label',old.label,'Biaya admin bulanan'));
  active:=coalesce((p_payload->>'isActive')::boolean,old.is_active,true);
  PERFORM private.assert_money(amt,false);
  IF waive IS NOT NULL THEN PERFORM private.assert_money(waive); END IF;
  IF dom IS NULL OR dom NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'MAYLIS: Choose a charge day from 1 to 31.'; END IF;
  IF length(lbl) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'MAYLIS: Keep the fee name between 1 and 60 characters.'; END IF;
  start:=private.fee_default_start(dom,this_month);
  IF p_action='create' THEN
   INSERT INTO public.account_fee_schedules(id,user_id,account_id,label,amount,day_of_month,waive_min_balance,effective_from)
   VALUES(result,u,acct,lbl,amt,dom,waive,start);
  ELSE
   IF active THEN PERFORM private.check_account(u,acct,public.book_today()); END IF;
   -- An edit never reaches back to earlier months unless the member opts in for this month.
   UPDATE public.account_fee_schedules SET label=lbl,amount=amt,day_of_month=dom,waive_min_balance=waive,is_active=active,
    effective_from=CASE WHEN this_month THEN start ELSE greatest(old.effective_from,start) END,updated_at=now()
   WHERE id=result AND user_id=u;
  END IF;
 END IF;
 SELECT to_jsonb(s) INTO fresh FROM public.account_fee_schedules s WHERE id=result AND user_id=u;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 VALUES(u,p_action||'_fee_schedule',result,CASE WHEN p_action='create' THEN NULL ELSE to_jsonb(old) END,fresh);
 IF p_action='create' THEN INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,'fee_schedule',p_payload,result); END IF;
 RETURN result;
END $$;

-- Restoring an archived account must not back-charge the archived months.
CREATE FUNCTION private.on_account_restored() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.account_fee_schedules SET effective_from=greatest(effective_from,private.fee_default_start(day_of_month,false)),updated_at=now()
 WHERE user_id=NEW.user_id AND account_id=NEW.id AND is_active;
 RETURN NEW;
END $$;
CREATE TRIGGER account_restored_fee_start AFTER UPDATE OF is_active ON public.accounts
 FOR EACH ROW WHEN(NOT OLD.is_active AND NEW.is_active) EXECUTE FUNCTION private.on_account_restored();

-- ============ idempotent booking of due monthly fees ============
-- Safe to call on every app open: the member lock serializes callers, and
-- fee_postings' primary key admits one outcome per schedule and month.
-- A fee that would overdraw a booked day is not recorded; it is reported as
-- needs_attention and retried on the next call until booked or skipped.
CREATE FUNCTION public.post_due_fees() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; today date; s record; p date; due date; bal numeric; tid uuid; cat uuid; item jsonb;
 posted jsonb:='[]'; waived jsonb:='[]'; attention jsonb:='[]';
BEGIN
 u:=private.lock_member();today:=public.book_today();
 SELECT id INTO cat FROM public.categories WHERE user_id IS NULL AND name='Bank Fee' AND type='expense';
 FOR s IN SELECT f.id,f.account_id,f.label,f.amount,f.day_of_month,f.waive_min_balance,f.effective_from,a.name account_name,a.opening_date
  FROM public.account_fee_schedules f JOIN public.accounts a ON (a.user_id,a.id)=(f.user_id,f.account_id)
  WHERE f.user_id=u AND f.is_active AND a.is_active ORDER BY f.created_at,f.id
 LOOP
  p:=greatest(s.effective_from,private.month_start(s.opening_date));
  WHILE p<=private.month_start(today) LOOP
   due:=private.fee_due_date(p,s.day_of_month);
   IF due<=today AND due>=s.opening_date AND NOT EXISTS(SELECT 1 FROM public.fee_postings WHERE schedule_id=s.id AND period=p) THEN
    item:=jsonb_build_object('scheduleId',s.id,'accountId',s.account_id,'accountName',s.account_name,'label',s.label,'period',p,'date',due,'amount',s.amount::text);
    bal:=NULL;
    IF s.waive_min_balance IS NOT NULL THEN
     SELECT coalesce(sum(delta),0) INTO bal FROM public.account_movements WHERE user_id=u AND account_id=s.account_id AND effective_date<due;
    END IF;
    IF bal IS NOT NULL AND bal>=s.waive_min_balance THEN
     INSERT INTO public.fee_postings(schedule_id,user_id,period,status) VALUES(s.id,u,p,'waived');
     waived:=waived||item;
    ELSE
     BEGIN
      tid:=gen_random_uuid();
      INSERT INTO public.transactions(id,user_id,account_id,category_id,type,amount,fee_amount,transaction_date,description,schedule_id,schedule_period)
      VALUES(tid,u,s.account_id,cat,'fee',s.amount,0,due,s.label,s.id,p);
      PERFORM private.assert_history(u,ARRAY[s.account_id]);
      INSERT INTO public.fee_postings(schedule_id,user_id,period,status,transaction_id) VALUES(s.id,u,p,'posted',tid);
      UPDATE public.accounts SET history_locked=true WHERE user_id=u AND id=s.account_id;
      INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
      SELECT u,'post_fee',tid,NULL,to_jsonb(t) FROM public.transactions t WHERE t.id=tid;
      posted:=posted||(item||jsonb_build_object('transactionId',tid));
     EXCEPTION WHEN raise_exception THEN
      attention:=attention||(item||jsonb_build_object('reason',CASE WHEN SQLERRM LIKE '%negative%' THEN 'insufficient_balance' ELSE 'invalid' END,
       'message',trim(substr(SQLERRM,strpos(SQLERRM,'MAYLIS:')+7))));
     END;
    END IF;
   END IF;
   p:=(p+interval '1 month')::date;
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('posted',posted,'waived',waived,'needs_attention',attention);
END $$;

-- Mark one month of a schedule free: removes its booked fee (if any) and keeps
-- the month closed so post_due_fees never books it again. Idempotent.
CREATE FUNCTION public.skip_fee_posting(p_schedule_id uuid,p_period date) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; s public.account_fee_schedules%ROWTYPE; fp public.fee_postings%ROWTYPE; old jsonb;
BEGIN
 u:=private.lock_member();
 SELECT * INTO s FROM public.account_fee_schedules WHERE id=p_schedule_id AND user_id=u;
 IF NOT FOUND THEN RAISE EXCEPTION 'MAYLIS: Fee schedule not found.'; END IF;
 IF p_period IS NULL OR NOT isfinite(p_period) OR p_period<>private.month_start(p_period) OR p_period>private.month_start(public.book_today()) THEN
  RAISE EXCEPTION 'MAYLIS: Choose a fee month up to this month.';
 END IF;
 SELECT * INTO fp FROM public.fee_postings WHERE schedule_id=s.id AND period=p_period FOR UPDATE;
 IF FOUND THEN
  IF fp.status<>'posted' THEN RETURN; END IF;
  IF fp.transaction_id IS NOT NULL THEN SELECT to_jsonb(t) INTO old FROM public.transactions t WHERE id=fp.transaction_id AND user_id=u; END IF;
  UPDATE public.fee_postings SET status='skipped',transaction_id=NULL,updated_at=now() WHERE schedule_id=s.id AND period=p_period;
  IF old IS NOT NULL THEN
   DELETE FROM public.transactions WHERE id=fp.transaction_id AND user_id=u;
   PERFORM private.assert_history(u,ARRAY[(old->>'account_id')::uuid]);
  END IF;
 ELSE
  INSERT INTO public.fee_postings(schedule_id,user_id,period,status) VALUES(s.id,u,p_period,'skipped');
 END IF;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 VALUES(u,'skip_fee',s.id,old,jsonb_build_object('period',p_period,'status','skipped'));
END $$;

-- ============ execution grants ============
REVOKE ALL ON FUNCTION private.month_start(date),private.fee_due_date(date,integer),private.fee_default_start(integer,boolean),private.on_account_restored() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.manage_fee_schedule(text,jsonb,uuid,uuid),public.post_due_fees(),public.skip_fee_posting(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.manage_fee_schedule(text,jsonb,uuid,uuid),public.post_due_fees(),public.skip_fee_posting(uuid,date) TO authenticated;
COMMIT;
