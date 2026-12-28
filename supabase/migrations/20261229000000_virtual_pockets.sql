-- Virtual pockets: emergency fund and savings set aside from the combined balance.
--  * public.pocket_moves: append-only journal of amounts set aside or released. No bank
--    balance moves, so account_movements and dashboard_summary are untouched.
--  * transactions.pocket: which pocket paid for an expense. Existing rows are 'bulanan'.
--  * A pocket's balance is always derived: its moves minus the expenses it paid for, so
--    editing or deleting an expense returns the money by itself.
--  * public.pocket_summary(): read-only figures. Monthly money is what is left of the total
--    after both pockets; the daily figure divides it by the days left in the period.
--  * A custom payday period is Lifetime Pro, enforced here.
-- Additive only: the app already deployed keeps working after this runs. The investment
-- fields are removed by a later migration, once the new app is live.
-- Safe to run more than once.
BEGIN;

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS pocket text NOT NULL DEFAULT 'bulanan';
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_pocket_valid;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_pocket_valid
 CHECK(pocket IN ('bulanan','tabungan','darurat') AND (pocket='bulanan' OR type='expense'));
CREATE INDEX IF NOT EXISTS transactions_pocket_idx ON public.transactions(user_id,pocket) WHERE pocket<>'bulanan';

CREATE TABLE IF NOT EXISTS public.pocket_moves (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 pocket text NOT NULL CHECK(pocket IN ('tabungan','darurat')),
 amount numeric(15,2) NOT NULL CHECK(amount<>0 AND abs(amount)<=999999999999.99 AND amount::text<>'NaN'),
 booked_date date NOT NULL DEFAULT public.book_today(),
 source text NOT NULL DEFAULT 'member' CHECK(source IN ('member','conversion')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pocket_moves_owner_idx ON public.pocket_moves(user_id,pocket);
ALTER TABLE public.pocket_moves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pocket_moves FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.pocket_moves TO authenticated,service_role;
DROP POLICY IF EXISTS member_read ON public.pocket_moves;
CREATE POLICY member_read ON public.pocket_moves FOR SELECT TO authenticated USING(user_id=auth.uid() AND (SELECT private.has_access()));

ALTER TABLE public.money_profiles ADD COLUMN IF NOT EXISTS pockets_set_at timestamptz;
ALTER TABLE public.money_profiles ADD COLUMN IF NOT EXISTS payday smallint;
ALTER TABLE public.money_profiles DROP CONSTRAINT IF EXISTS money_profiles_payday_valid;
ALTER TABLE public.money_profiles ADD CONSTRAINT money_profiles_payday_valid CHECK(payday BETWEEN 1 AND 28);

-- ============ helpers ============
CREATE OR REPLACE FUNCTION private.pocket_balance(u uuid,p text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT (SELECT coalesce(sum(amount),0) FROM public.pocket_moves WHERE user_id=u AND pocket=p)
  -(SELECT coalesce(sum(amount+fee_amount),0) FROM public.transactions WHERE user_id=u AND pocket=p)
$$;
-- The spending period holding a date. No payday means the calendar month (payday 1).
CREATE OR REPLACE FUNCTION private.pocket_period(d date,dom integer,OUT period_start date,OUT period_end date,OUT days_left integer)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT s,(s+interval '1 month')::date-1,(s+interval '1 month')::date-d
 FROM (SELECT (date_trunc('month',d::timestamp)-CASE WHEN extract(day FROM d)<coalesce(dom,1) THEN interval '1 month' ELSE interval '0' END)::date+coalesce(dom,1)-1 s) x
$$;
REVOKE ALL ON FUNCTION private.pocket_balance(uuid,text),private.pocket_period(date,integer) FROM PUBLIC,anon,authenticated,service_role;

-- ============ set both pockets to the amounts the member wants ============
-- The server works out the difference. Expected amounts reject a screen that went stale.
CREATE OR REPLACE FUNCTION public.set_pockets(p_emergency numeric,p_savings numeric,p_expected_emergency numeric,p_expected_savings numeric,p_request_id uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid; payload jsonb; e numeric; s numeric; total numeric;
BEGIN
 u:=private.lock_member();
 payload:=jsonb_build_object('emergency',p_emergency,'savings',p_savings,'expected_emergency',p_expected_emergency,'expected_savings',p_expected_savings);
 result:=private.replay_request(u,p_request_id,'pockets',payload);IF result IS NOT NULL THEN RETURN result; END IF;
 PERFORM private.assert_money(p_emergency);PERFORM private.assert_money(p_savings);
 e:=private.pocket_balance(u,'darurat');s:=private.pocket_balance(u,'tabungan');
 IF p_expected_emergency IS DISTINCT FROM e OR p_expected_savings IS DISTINCT FROM s THEN RAISE EXCEPTION 'MAYLIS: Your pockets changed in the meantime. Review the new amounts and try again.'; END IF;
 SELECT coalesce(sum(delta),0) INTO total FROM public.account_movements WHERE user_id=u AND effective_date<=public.book_today();
 -- Someone already short may still lower the pockets step by step.
 IF p_emergency+p_savings>total AND p_emergency+p_savings>e+s THEN RAISE EXCEPTION 'MAYLIS: You cannot set aside more than your total money.'; END IF;
 result:=gen_random_uuid();
 INSERT INTO public.pocket_moves(user_id,pocket,amount)
  SELECT u,x.pocket,x.delta FROM (VALUES('darurat',p_emergency-e),('tabungan',p_savings-s)) x(pocket,delta) WHERE x.delta<>0;
 INSERT INTO public.money_profiles(user_id,pockets_set_at) VALUES(u,now())
  ON CONFLICT(user_id) DO UPDATE SET pockets_set_at=coalesce(public.money_profiles.pockets_set_at,excluded.pockets_set_at);
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
  VALUES(u,'set_pockets',result,jsonb_build_object('darurat',e,'tabungan',s),jsonb_build_object('darurat',p_emergency,'tabungan',p_savings));
 INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,'pockets',payload,result);
 RETURN result;
END $$;

-- ============ read-only figures ============
-- Months exclude spending paid from savings or the emergency fund: a one-off purchase should
-- not raise the usual monthly spending that the emergency target is based on.
CREATE OR REPLACE FUNCTION public.pocket_summary() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); today date:=public.book_today(); cur date; prof public.money_profiles%ROWTYPE; period record; result jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 cur:=private.month_start(today);
 SELECT * INTO prof FROM public.money_profiles WHERE user_id=u;
 IF NOT private.is_pro(u) THEN prof.payday:=NULL; END IF;
 SELECT * INTO period FROM private.pocket_period(today,prof.payday);
 WITH spend AS (
  SELECT transaction_date d,fee_amount+CASE WHEN type IN('expense','fee') THEN amount ELSE 0 END v,(type='expense')::integer n
  FROM public.transactions WHERE user_id=u AND pocket='bulanan' AND transaction_date<=today
  UNION ALL SELECT transaction_date,fee_amount,0 FROM public.transfers WHERE user_id=u AND transaction_date<=today
 )
 SELECT jsonb_build_object(
  'as_of',today,'period_start',period.period_start,'period_end',period.period_end,'days_left',period.days_left,
  'configured',prof.pockets_set_at IS NOT NULL,
  'account_count',(SELECT count(*)::integer FROM public.accounts WHERE user_id=u),
  'total_money',(SELECT coalesce(sum(delta),0)::text FROM public.account_movements WHERE user_id=u AND effective_date<=today),
  'emergency',private.pocket_balance(u,'darurat')::text,
  'savings',private.pocket_balance(u,'tabungan')::text,
  'spent_today',(SELECT coalesce(sum(v),0)::text FROM spend WHERE d=today),
  'spent_period',(SELECT coalesce(sum(v),0)::text FROM spend WHERE d>=period.period_start),
  'first_entry_date',least((SELECT min(transaction_date) FROM public.transactions WHERE user_id=u AND schedule_id IS NULL),(SELECT min(transaction_date) FROM public.transfers WHERE user_id=u)),
  'months',(SELECT jsonb_agg(jsonb_build_object('month',m.m,
     'outflow',(SELECT coalesce(sum(v),0)::text FROM spend WHERE private.month_start(d)=m.m),
     'expense_entries',(SELECT coalesce(sum(n),0)::integer FROM spend WHERE private.month_start(d)=m.m)) ORDER BY m.m)
    FROM (SELECT (cur-make_interval(months=>g))::date m FROM generate_series(1,3) g) m),
  'profile',CASE WHEN prof.user_id IS NULL THEN NULL ELSE jsonb_build_object('dependents_profile',prof.dependents_profile,
    'manual_monthly_expense',prof.manual_monthly_expense::text,'custom_multiplier',prof.custom_multiplier,
    'manual_ef_target',prof.manual_ef_target::text,'payday',prof.payday) END
 ) INTO result;
 RETURN result;
END $$;

-- ============ settings: the existing function plus payday (Pro) ============
CREATE OR REPLACE FUNCTION public.save_money_profile(p_payload jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; k text; v jsonb; old public.money_profiles%ROWTYPE; nxt public.money_profiles%ROWTYPE;
BEGIN
 u:=private.lock_member();
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
 FOR k,v IN SELECT * FROM jsonb_each(p_payload) LOOP
  IF k NOT IN ('dependents_profile','manual_monthly_expense','has_high_interest_debt','custom_multiplier','manual_ef_target','risk_profile','horizon','payday') THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  CONTINUE WHEN v='null'::jsonb;
  IF k IN ('custom_multiplier','manual_ef_target','risk_profile','horizon','payday') AND NOT private.is_pro(u) THEN RAISE EXCEPTION 'MAYLIS: This setting is a Lifetime Pro feature.'; END IF;
  IF k IN ('manual_monthly_expense','manual_ef_target') THEN
   IF jsonb_typeof(v)<>'string' OR (v#>>'{}') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' THEN RAISE EXCEPTION 'MAYLIS: Enter a valid amount with at most two decimal places.'; END IF;
   PERFORM private.assert_money((v#>>'{}')::numeric,false,false);
  ELSIF k='has_high_interest_debt' THEN
   IF jsonb_typeof(v)<>'boolean' THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  ELSIF k='custom_multiplier' THEN
   IF jsonb_typeof(v)<>'number' OR (v#>>'{}') NOT IN ('3','6','9','12') THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  ELSIF k='payday' THEN
   IF jsonb_typeof(v)<>'number' OR (v#>>'{}') !~ '^([1-9]|1[0-9]|2[0-8])$' THEN RAISE EXCEPTION 'MAYLIS: Choose a payday from 1 to 28.'; END IF;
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
 IF p_payload ? 'payday' THEN nxt.payday:=(p_payload->>'payday')::smallint; END IF;
 IF old.user_id IS NOT NULL AND to_jsonb(old)-'updated_at'=to_jsonb(nxt)-'updated_at' THEN RETURN; END IF;
 nxt.updated_at:=now();
 INSERT INTO public.money_profiles SELECT nxt.*
 ON CONFLICT(user_id) DO UPDATE SET dependents_profile=excluded.dependents_profile,manual_monthly_expense=excluded.manual_monthly_expense,
  has_high_interest_debt=excluded.has_high_interest_debt,custom_multiplier=excluded.custom_multiplier,manual_ef_target=excluded.manual_ef_target,
  risk_profile=excluded.risk_profile,horizon=excluded.horizon,payday=excluded.payday,updated_at=excluded.updated_at;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 VALUES(u,'save_money_profile',u,CASE WHEN old.user_id IS NULL THEN NULL ELSE to_jsonb(old) END,to_jsonb(nxt));
END $$;

-- ============ entries: the existing function plus the paying pocket ============
CREATE OR REPLACE FUNCTION public.mutate_entry(p_kind text,p_action text,p_payload jsonb DEFAULT '{}'::jsonb,p_id uuid DEFAULT NULL,p_request_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid; old jsonb; fresh jsonb; ids uuid[]:='{}'; a uuid; b uuid; c uuid; typ text; amount numeric; fee numeric; tax numeric:=0; fk text; fa uuid; d date; note text; pk text:='bulanan';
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
    -- Which pocket pays. Clients that send no pocket keep the stored one on edit, else monthly.
    pk:=CASE WHEN p_payload ? 'pocket' THEN coalesce(p_payload->>'pocket','bulanan')
     WHEN typ='expense' THEN coalesce(old->>'pocket','bulanan') ELSE 'bulanan' END;
    IF pk NOT IN('bulanan','tabungan','darurat') THEN RAISE EXCEPTION 'MAYLIS: Choose a valid pocket.'; END IF;
    IF pk<>'bulanan' AND typ<>'expense' THEN RAISE EXCEPTION 'MAYLIS: Only spending can be paid from a pocket.'; END IF;
   ELSE IF length(coalesce(note,''))<3 OR fee<>0 THEN RAISE EXCEPTION 'MAYLIS: A correction needs a reason and has no fee.'; END IF; END IF;
  END IF;
 END IF;
 IF p_kind='transaction' THEN
  IF p_action='create' THEN INSERT INTO public.transactions(id,user_id,account_id,category_id,type,amount,fee_amount,tax_amount,transaction_date,description,pocket) VALUES(result,u,a,c,typ,amount,fee,tax,d,note,pk);
  ELSIF p_action='update' THEN UPDATE public.transactions SET account_id=a,category_id=c,type=typ,amount=(p_payload->>'amount')::numeric,fee_amount=fee,tax_amount=tax,transaction_date=d,description=note,pocket=pk WHERE id=result AND user_id=u;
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
 IF pk<>'bulanan' AND private.pocket_balance(u,pk)<0 THEN RAISE EXCEPTION 'MAYLIS: This pocket does not have enough money. Pay from monthly spending or lower the amount.'; END IF;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state) VALUES(u,p_action||'_'||p_kind,result,old,fresh);
 IF p_action='create' THEN INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,p_kind,p_payload,result); END IF;
 RETURN result;
END $$;

CREATE OR REPLACE VIEW public.ledger_entries WITH(security_invoker=true) AS
 SELECT t.user_id,t.id,'transaction'::text kind,t.transaction_date date,t.created_at,t.description,t.amount,t.fee_amount fee,t.type flavor,t.type transaction_type,t.account_id,t.category_id,NULL::uuid from_account_id,NULL::uuid to_account_id,
 concat_ws(' ',t.description,a.name,c.name,t.type) search_text,
 NULL::text fee_kind,NULL::uuid fee_account_id,t.tax_amount tax,t.schedule_id,t.pocket
 FROM public.transactions t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.account_id) LEFT JOIN public.categories c ON c.id=t.category_id AND(c.user_id=t.user_id OR c.user_id IS NULL)
 UNION ALL
 SELECT t.user_id,t.id,'transfer',t.transaction_date,t.created_at,t.description,t.amount,t.fee_amount,
 CASE WHEN a.type<>'cash' AND b.type='cash' THEN 'withdrawal' WHEN a.type='cash' AND b.type<>'cash' THEN 'deposit' ELSE 'transfer' END,NULL,NULL,NULL,t.from_account_id,t.to_account_id,
 concat_ws(' ',t.description,a.name,b.name,'transfer',CASE WHEN a.type<>'cash' AND b.type='cash' THEN 'withdrawal' WHEN a.type='cash' AND b.type<>'cash' THEN 'deposit' ELSE '' END),
 t.fee_kind,t.fee_account_id,NULL::numeric,NULL::uuid,NULL::text
 FROM public.transfers t JOIN public.accounts a ON(a.user_id,a.id)=(t.user_id,t.from_account_id) JOIN public.accounts b ON(b.user_id,b.id)=(t.user_id,t.to_account_id)
 UNION ALL
 SELECT t.user_id,t.id,'adjustment',t.transaction_date,t.created_at,t.description,t.amount,0::numeric,'adjustment',NULL,t.account_id,NULL,NULL,NULL,concat_ws(' ',t.description,a.name,'balance correction'),
 NULL::text,NULL::uuid,NULL::numeric,NULL::uuid,NULL::text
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
 SELECT jsonb_build_object('entries',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'kind',kind,'date',date,'createdAt',created_at,'description',description,'amount',amount::text,'fee',fee::text,'flavor',flavor,'transactionType',transaction_type,'accountId',account_id,'categoryId',category_id,'fromAccountId',from_account_id,'toAccountId',to_account_id,'feeKind',fee_kind,'feeAccountId',fee_account_id,'tax',tax::text,'scheduleId',schedule_id,'pocket',pocket)) ORDER BY date DESC,created_at DESC,id DESC,kind DESC) FROM page),'[]'::jsonb),
 'next_cursor',CASE WHEN(SELECT count(*) FROM candidates)>p_limit THEN(SELECT jsonb_build_object('date',date,'createdAt',created_at,'id',id,'kind',kind) FROM page ORDER BY date,created_at,id,kind LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END $$;

-- ============ one-time conversion of account purposes ============
-- Investment accounts become savings, so that money is never shown as safe to spend.
-- Members who already have pockets are left alone, which makes a second run harmless.
WITH src AS (
 SELECT p.user_id,CASE WHEN p.purpose='darurat' THEN 'darurat' ELSE 'tabungan' END pocket,sum(b.balance) amount
 FROM public.account_purposes p JOIN public.account_balances b ON b.user_id=p.user_id AND b.account_id=p.account_id
 WHERE p.purpose IN('darurat','tabungan','investasi')
  AND NOT EXISTS(SELECT 1 FROM public.pocket_moves m WHERE m.user_id=p.user_id)
  AND NOT EXISTS(SELECT 1 FROM public.money_profiles f WHERE f.user_id=p.user_id AND f.pockets_set_at IS NOT NULL)
 GROUP BY 1,2 HAVING sum(b.balance)>0
),moved AS (
 INSERT INTO public.pocket_moves(user_id,pocket,amount,source) SELECT user_id,pocket,amount,'conversion' FROM src RETURNING id,user_id,pocket,amount
),logged AS (
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 SELECT user_id,'convert_pockets',id,NULL,jsonb_build_object(pocket,amount) FROM moved
)
INSERT INTO public.money_profiles(user_id,pockets_set_at) SELECT DISTINCT user_id,now() FROM moved
 ON CONFLICT(user_id) DO UPDATE SET pockets_set_at=excluded.pockets_set_at;

REVOKE ALL ON FUNCTION public.set_pockets(numeric,numeric,numeric,numeric,uuid),public.pocket_summary() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_pockets(numeric,numeric,numeric,numeric,uuid),public.pocket_summary() TO authenticated;
COMMIT;
