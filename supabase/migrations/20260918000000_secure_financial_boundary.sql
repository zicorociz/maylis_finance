-- Phase 0. Apply atomically. Invalid legacy financial rows STOP this migration;
-- nothing is silently deleted, reassigned, rounded or treated as verified access.
BEGIN;
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.transactions t JOIN public.accounts a ON a.id=t.account_id WHERE t.user_id<>a.user_id)
 OR EXISTS(SELECT 1 FROM public.transfers t JOIN public.accounts a ON a.id=t.from_account_id JOIN public.accounts b ON b.id=t.to_account_id WHERE t.user_id<>a.user_id OR t.user_id<>b.user_id)
 OR EXISTS(SELECT 1 FROM public.transactions t JOIN public.categories c ON c.id=t.category_id WHERE (c.user_id IS NOT NULL AND c.user_id<>t.user_id) OR c.type<>CASE WHEN t.type IN ('income','interest') THEN 'income' ELSE 'expense' END)
 THEN RAISE EXCEPTION 'MAYLIS: Migration stopped: legacy ownership/category violations require review. Run supabase/operations/preflight.sql.'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounts WHERE initial_balance::text IN ('NaN','Infinity','-Infinity') OR initial_balance<0 OR initial_balance>999999999999.99 OR admin_fee::text='NaN' OR admin_fee>999999999999.99 OR interest_rate::text='NaN')
 OR EXISTS(SELECT 1 FROM public.transactions WHERE amount::text='NaN' OR fee_amount::text='NaN' OR amount>999999999999.99 OR fee_amount>999999999999.99 OR NOT isfinite(transaction_date) OR transaction_date<'1900-01-01' OR transaction_date>(now() AT TIME ZONE 'Asia/Jakarta')::date)
 OR EXISTS(SELECT 1 FROM public.transfers WHERE amount::text='NaN' OR fee_amount::text='NaN' OR amount>999999999999.99 OR fee_amount>999999999999.99 OR NOT isfinite(transaction_date) OR transaction_date<'1900-01-01' OR transaction_date>(now() AT TIME ZONE 'Asia/Jakarta')::date)
 THEN RAISE EXCEPTION 'MAYLIS: Migration stopped: invalid or future legacy money requires review. No rows were changed.'; END IF;
END $$;

CREATE TABLE private.entitlement_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 previous_status text, next_status text NOT NULL, reference text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.financial_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 operation text NOT NULL, resource_id uuid NOT NULL, before_state jsonb, after_state jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.create_requests (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, request_id uuid NOT NULL,
 operation text NOT NULL, payload jsonb NOT NULL, result_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,request_id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON private.entitlement_events, private.financial_events TO service_role;

-- Legacy active flags cannot prove a purchase: retain an audit record, then require
-- trusted re-provisioning. Financial data stays intact. See deployment runbook.
INSERT INTO private.entitlement_events(user_id,previous_status,next_status,reference)
 SELECT user_id,access_status,'pending','legacy-review:'||user_id FROM public.profiles WHERE access_status='active';
UPDATE public.profiles SET access_status='pending' WHERE access_status='active';
ALTER TABLE public.profiles ALTER COLUMN access_status SET DEFAULT 'pending';
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 INSERT INTO public.profiles(user_id,full_name,email,access_status)
 VALUES(NEW.id,left(NEW.raw_user_meta_data->>'full_name',80),NEW.email,'pending') ON CONFLICT(user_id) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.profiles TO authenticated,service_role;
DROP POLICY profiles_insert_own ON public.profiles;
DROP POLICY profiles_update_own ON public.profiles;
DROP POLICY profiles_delete_own ON public.profiles;

CREATE FUNCTION private.has_access() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid() AND access_status='active')
$$;
CREATE FUNCTION public.book_today() RETURNS date LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date
$$;
-- Every financial writer locks the same per-user row BEFORE reading state.
-- VOLATILE functions obtain fresh READ COMMITTED snapshots after waiting.
CREATE FUNCTION private.lock_member() RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); s text;
BEGIN
 -- Waiting on a row lock must be followed by fresh statement snapshots.
 -- Reject caller isolation modes with a fixed transaction snapshot explicitly.
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'MAYLIS: Financial writes require read committed isolation. Retry in a new transaction.' USING ERRCODE='25001'; END IF;
 IF u IS NULL THEN RAISE EXCEPTION 'MAYLIS: Sign in to continue.' USING ERRCODE='42501'; END IF;
 SELECT access_status INTO s FROM public.profiles WHERE user_id=u FOR UPDATE;
 IF s IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'MAYLIS: Your access is not active. Refresh access or contact your purchase provider.' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;
CREATE FUNCTION public.provision_access(p_user_id uuid,p_status text,p_reference text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE old_status text; e private.entitlement_events%ROWTYPE;
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('active','pending','inactive') OR length(btrim(coalesce(p_reference,'')))<3 THEN RAISE EXCEPTION 'Invalid provisioning request'; END IF;
 INSERT INTO public.profiles(user_id,email,access_status) SELECT id,email,'pending' FROM auth.users WHERE id=p_user_id ON CONFLICT(user_id) DO NOTHING;
 SELECT access_status INTO old_status FROM public.profiles WHERE user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown user'; END IF;
 SELECT * INTO e FROM private.entitlement_events WHERE reference=p_reference;
 IF FOUND THEN
  IF e.user_id<>p_user_id OR e.next_status<>p_status THEN RAISE EXCEPTION 'Provisioning reference already used'; END IF;
  RETURN;
 END IF;
 UPDATE public.profiles SET access_status=p_status WHERE user_id=p_user_id;
 INSERT INTO private.entitlement_events(user_id,previous_status,next_status,reference) VALUES(p_user_id,old_status,p_status,p_reference);
END $$;

ALTER TABLE public.accounts ADD COLUMN opening_date date;
ALTER TABLE public.accounts ADD COLUMN opening_date_assumed boolean NOT NULL DEFAULT false;
ALTER TABLE public.accounts ADD COLUMN history_locked boolean NOT NULL DEFAULT false;
-- Preserve all old rows; infer a conservative effective date and expose that fact.
UPDATE public.accounts a SET opening_date=least((a.created_at AT TIME ZONE 'Asia/Jakarta')::date,coalesce((SELECT min(d) FROM (
 SELECT transaction_date d FROM public.transactions WHERE account_id=a.id
 UNION ALL SELECT transaction_date FROM public.transfers WHERE from_account_id=a.id OR to_account_id=a.id
) h),public.book_today())),opening_date_assumed=true,
 history_locked=EXISTS(SELECT 1 FROM public.transactions WHERE account_id=a.id) OR EXISTS(SELECT 1 FROM public.transfers WHERE from_account_id=a.id OR to_account_id=a.id);
ALTER TABLE public.accounts ALTER COLUMN opening_date SET NOT NULL;
ALTER TABLE public.accounts ADD CONSTRAINT accounts_owner_key UNIQUE(user_id,id);
ALTER TABLE public.accounts ADD CONSTRAINT accounts_money_finite CHECK(initial_balance>=0 AND initial_balance<=999999999999.99 AND initial_balance::text<>'NaN' AND admin_fee<=999999999999.99 AND admin_fee::text<>'NaN' AND (interest_rate IS NULL OR interest_rate::text<>'NaN'));
ALTER TABLE public.transactions DROP CONSTRAINT transactions_account_id_fkey;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_owned_account FOREIGN KEY(user_id,account_id) REFERENCES public.accounts(user_id,id) ON DELETE RESTRICT;
ALTER TABLE public.transfers DROP CONSTRAINT transfers_from_account_id_fkey;
ALTER TABLE public.transfers DROP CONSTRAINT transfers_to_account_id_fkey;
ALTER TABLE public.transfers ADD CONSTRAINT transfers_owned_source FOREIGN KEY(user_id,from_account_id) REFERENCES public.accounts(user_id,id) ON DELETE RESTRICT;
ALTER TABLE public.transfers ADD CONSTRAINT transfers_owned_destination FOREIGN KEY(user_id,to_account_id) REFERENCES public.accounts(user_id,id) ON DELETE RESTRICT;
ALTER TABLE public.transactions DROP CONSTRAINT transactions_category_id_fkey;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_category_id_fkey FOREIGN KEY(category_id) REFERENCES public.categories(id) ON DELETE RESTRICT;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_finite CHECK(amount<=999999999999.99 AND fee_amount<=999999999999.99 AND amount::text<>'NaN' AND fee_amount::text<>'NaN');
ALTER TABLE public.transfers ADD CONSTRAINT transfers_finite CHECK(amount<=999999999999.99 AND fee_amount<=999999999999.99 AND amount::text<>'NaN' AND fee_amount::text<>'NaN');
CREATE TABLE public.balance_adjustments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 account_id uuid NOT NULL,amount numeric(15,2) NOT NULL CHECK(amount<>0 AND abs(amount)<=999999999999.99 AND amount::text<>'NaN'),
 transaction_date date NOT NULL,description text NOT NULL CHECK(length(btrim(description)) BETWEEN 3 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(user_id,account_id) REFERENCES public.accounts(user_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.balance_adjustments ENABLE ROW LEVEL SECURITY;
CREATE INDEX adjustments_account_date ON public.balance_adjustments(user_id,account_id,transaction_date);

-- Remove every permissive legacy financial policy and direct write grant.
DO $$ DECLARE r record; t text; BEGIN
 FOR r IN SELECT tablename,policyname FROM pg_policies WHERE schemaname='public' AND tablename IN ('accounts','transactions','transfers','categories','bank_rules','balance_adjustments') LOOP
  EXECUTE format('DROP POLICY %I ON public.%I',r.policyname,r.tablename);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['accounts','transactions','transfers','categories','bank_rules','balance_adjustments'] LOOP
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated,service_role',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['accounts','transactions','transfers','balance_adjustments'] LOOP
  EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO authenticated USING (user_id=auth.uid() AND (SELECT private.has_access()))',t);
 END LOOP;
END $$;
CREATE POLICY member_categories ON public.categories FOR SELECT TO authenticated USING((user_id=auth.uid() OR user_id IS NULL) AND (SELECT private.has_access()));
CREATE POLICY member_bank_rules ON public.bank_rules FOR SELECT TO authenticated USING(is_active AND (SELECT private.has_access()));

-- A single normalized movement stream powers endpoints and balance validation.
-- Definer consumers always constrain user_id; browser consumers use base RLS.
CREATE VIEW public.account_movements WITH(security_invoker=true) AS
 SELECT a.user_id,a.id account_id,a.id entry_id,'opening'::text kind,a.opening_date effective_date,a.initial_balance delta FROM public.accounts a
 UNION ALL SELECT t.user_id,t.account_id,t.id,'transaction',t.transaction_date,CASE WHEN t.type IN('income','interest') THEN t.amount ELSE -t.amount END-t.fee_amount FROM public.transactions t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.account_id)
 UNION ALL SELECT t.user_id,t.from_account_id,t.id,'transfer',t.transaction_date,-(t.amount+t.fee_amount) FROM public.transfers t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.from_account_id)
 UNION ALL SELECT t.user_id,t.to_account_id,t.id,'transfer',t.transaction_date,t.amount FROM public.transfers t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.to_account_id)
 UNION ALL SELECT t.user_id,t.account_id,t.id,'adjustment',t.transaction_date,t.amount FROM public.balance_adjustments t JOIN public.accounts a ON (a.user_id,a.id)=(t.user_id,t.account_id);
REVOKE ALL ON public.account_movements FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.account_movements TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.calc_account_balance(_account_id uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(sum(m.delta),0) FROM public.account_movements m JOIN public.accounts a ON (a.user_id,a.id)=(m.user_id,m.account_id) WHERE a.id=_account_id AND m.effective_date<=public.book_today()
$$;
CREATE FUNCTION private.assert_money(v numeric,allow_zero boolean DEFAULT true,allow_negative boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF v IS NULL OR v::text IN('NaN','Infinity','-Infinity') OR abs(v)>999999999999.99 OR trunc(v,2)<>v OR (NOT allow_negative AND v<0) OR (NOT allow_zero AND v=0)
 THEN RAISE EXCEPTION 'MAYLIS: Enter a valid amount with at most two decimal places.'; END IF;
END $$;
CREATE FUNCTION private.assert_date(d date) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN IF d IS NULL OR NOT isfinite(d) OR d<'1900-01-01' OR d>public.book_today() THEN RAISE EXCEPTION 'MAYLIS: Use a booked date from 1900 through today (Jakarta time). Future entries are not supported.'; END IF; END $$;
CREATE FUNCTION private.check_account(u uuid,a uuid,d date,require_active boolean DEFAULT true) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r public.accounts%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.accounts WHERE id=a AND user_id=u;
 IF NOT FOUND THEN RAISE EXCEPTION 'MAYLIS: Account not found.'; END IF;
 IF require_active AND NOT r.is_active THEN RAISE EXCEPTION 'MAYLIS: Restore this account before adding or editing entries.'; END IF;
 IF d<r.opening_date THEN RAISE EXCEPTION 'MAYLIS: An entry cannot be dated before its account opening.'; END IF;
END $$;
CREATE FUNCTION private.check_category(u uuid,c uuid,t text,required boolean DEFAULT true) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF c IS NULL THEN
  IF required AND t IN('income','expense') THEN RAISE EXCEPTION 'MAYLIS: Choose a category.'; END IF;
  RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.categories WHERE id=c AND (user_id IS NULL OR user_id=u) AND type=CASE WHEN t IN('income','interest') THEN 'income' ELSE 'expense' END)
 THEN RAISE EXCEPTION 'MAYLIS: Choose a matching category that belongs to you.'; END IF;
END $$;
-- Defense in depth for trusted imports; foreign keys also enforce account ownership.
CREATE FUNCTION private.validate_ledger_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM private.assert_date(NEW.transaction_date);
 IF TG_TABLE_NAME='transactions' THEN
  PERFORM private.check_account(NEW.user_id,NEW.account_id,NEW.transaction_date,false);
  PERFORM private.check_category(NEW.user_id,NEW.category_id,NEW.type,false);
 ELSIF TG_TABLE_NAME='transfers' THEN
  PERFORM private.check_account(NEW.user_id,NEW.from_account_id,NEW.transaction_date,false);
  PERFORM private.check_account(NEW.user_id,NEW.to_account_id,NEW.transaction_date,false);
 ELSE PERFORM private.check_account(NEW.user_id,NEW.account_id,NEW.transaction_date,false);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_transaction BEFORE INSERT OR UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION private.validate_ledger_row();
CREATE TRIGGER validate_transfer BEFORE INSERT OR UPDATE ON public.transfers FOR EACH ROW EXECUTE FUNCTION private.validate_ledger_row();
CREATE TRIGGER validate_adjustment BEFORE INSERT OR UPDATE ON public.balance_adjustments FOR EACH ROW EXECUTE FUNCTION private.validate_ledger_row();
CREATE FUNCTION private.assert_history(u uuid,ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM (
  SELECT account_id,sum(sum(delta)) OVER(PARTITION BY account_id ORDER BY effective_date) balance
  FROM public.account_movements WHERE user_id=u AND account_id=ANY(ids) GROUP BY account_id,effective_date
 ) h WHERE balance<0 OR balance::text='NaN') THEN RAISE EXCEPTION 'MAYLIS: This change would make an account balance negative on a booked day. Check its amount and date.'; END IF;
 IF (SELECT coalesce(sum(delta),0) FROM public.account_movements WHERE user_id=u AND effective_date<=public.book_today())>9000000000000 THEN RAISE EXCEPTION 'MAYLIS: Total wealth exceeds the supported range.'; END IF;
END $$;
CREATE FUNCTION private.replay_request(u uuid,r uuid,op text,p jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE old private.create_requests%ROWTYPE;
BEGIN
 IF r IS NULL THEN RAISE EXCEPTION 'MAYLIS: A request ID is required. Refresh the application.'; END IF;
 SELECT * INTO old FROM private.create_requests WHERE user_id=u AND request_id=r;
 IF FOUND THEN
  IF old.operation<>op OR old.payload IS DISTINCT FROM p THEN RAISE EXCEPTION 'MAYLIS: This request ID was already used for different details.'; END IF;
  RETURN old.result_id;
 END IF;
 RETURN NULL;
END $$;

-- Remove all legacy financial RPC entry points, not merely their UI callers.
DROP FUNCTION public.create_transaction(uuid,text,numeric,numeric,uuid,date,text);
DROP FUNCTION public.update_transaction(uuid,uuid,text,numeric,numeric,uuid,date,text);
DROP FUNCTION public.delete_transaction(uuid);
DROP FUNCTION public.create_transfer(uuid,uuid,numeric,numeric,date,text);
DROP FUNCTION public.update_transfer(uuid,uuid,uuid,numeric,numeric,date,text);
DROP FUNCTION public.delete_transfer(uuid);
DROP FUNCTION public.assert_account_owned(uuid);
DROP FUNCTION public.assert_category_allowed(uuid);
DROP FUNCTION public.assert_non_negative(uuid);

CREATE FUNCTION public.mutate_entry(p_kind text,p_action text,p_payload jsonb DEFAULT '{}'::jsonb,p_id uuid DEFAULT NULL,p_request_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid; old jsonb; fresh jsonb; ids uuid[]:='{}'; a uuid; b uuid; c uuid; typ text; amount numeric; fee numeric; d date; note text;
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
  ELSE SELECT to_jsonb(t),ARRAY[t.from_account_id,t.to_account_id] INTO old,ids FROM public.transfers t WHERE id=p_id AND user_id=u; END IF;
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
  ELSE
   a:=(p_payload->>'accountId')::uuid;PERFORM private.check_account(u,a,d);ids:=ids||a;
   IF p_kind='transaction' THEN
    typ:=p_payload->>'type';c:=(p_payload->>'categoryId')::uuid;
    IF typ IS NULL OR typ NOT IN('income','expense','interest','fee') THEN RAISE EXCEPTION 'MAYLIS: Invalid transaction type.'; END IF;
    PERFORM private.check_category(u,c,typ);
   ELSE IF length(coalesce(note,''))<3 OR fee<>0 THEN RAISE EXCEPTION 'MAYLIS: A correction needs a reason and has no fee.'; END IF; END IF;
  END IF;
 END IF;
 IF p_kind='transaction' THEN
  IF p_action='create' THEN INSERT INTO public.transactions(id,user_id,account_id,category_id,type,amount,fee_amount,transaction_date,description) VALUES(result,u,a,c,typ,amount,fee,d,note);
  ELSIF p_action='update' THEN UPDATE public.transactions SET account_id=a,category_id=c,type=typ,amount=(p_payload->>'amount')::numeric,fee_amount=fee,transaction_date=d,description=note WHERE id=result AND user_id=u;
  ELSE DELETE FROM public.transactions WHERE id=result AND user_id=u; END IF;
  SELECT to_jsonb(t) INTO fresh FROM public.transactions t WHERE id=result AND user_id=u;
 ELSIF p_kind='transfer' THEN
  IF p_action='create' THEN INSERT INTO public.transfers(id,user_id,from_account_id,to_account_id,amount,fee_amount,transaction_date,description) VALUES(result,u,a,b,amount,fee,d,note);
  ELSIF p_action='update' THEN UPDATE public.transfers SET from_account_id=a,to_account_id=b,amount=(p_payload->>'amount')::numeric,fee_amount=fee,transaction_date=d,description=note WHERE id=result AND user_id=u;
  ELSE DELETE FROM public.transfers WHERE id=result AND user_id=u; END IF;
  SELECT to_jsonb(t) INTO fresh FROM public.transfers t WHERE id=result AND user_id=u;
 ELSE
  INSERT INTO public.balance_adjustments(id,user_id,account_id,amount,transaction_date,description) VALUES(result,u,a,amount,d,note);
  SELECT to_jsonb(t) INTO fresh FROM public.balance_adjustments t WHERE id=result AND user_id=u;
 END IF;
 UPDATE public.accounts SET history_locked=true WHERE user_id=u AND id=ANY(ids);
 PERFORM private.assert_history(u,ids);
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state) VALUES(u,p_action||'_'||p_kind,result,old,fresh);
 IF p_action='create' THEN INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,p_kind,p_payload,result); END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.manage_account(p_action text,p_payload jsonb DEFAULT '{}'::jsonb,p_id uuid DEFAULT NULL,p_request_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid; old public.accounts%ROWTYPE; fresh jsonb; bal numeric; admin numeric; rate numeric; opening date; typ text; nm text;
BEGIN
 u:=private.lock_member();
 IF p_action IS NULL OR p_action NOT IN('create','update','delete') OR p_payload IS NULL THEN RAISE EXCEPTION 'MAYLIS: Invalid account request.'; END IF;
 IF p_action='create' THEN
  result:=private.replay_request(u,p_request_id,'account',p_payload);IF result IS NOT NULL THEN RETURN result; END IF;result:=gen_random_uuid();
 ELSE
  SELECT * INTO old FROM public.accounts WHERE id=p_id AND user_id=u;
  IF NOT FOUND THEN RAISE EXCEPTION 'MAYLIS: Account not found.'; END IF;result:=p_id;
 END IF;
 IF p_action='delete' THEN
  IF old.history_locked THEN RAISE EXCEPTION 'MAYLIS: This account has financial history. Archive it instead.'; END IF;
  DELETE FROM public.accounts WHERE id=p_id AND user_id=u;
 ELSE
  bal:=coalesce((p_payload->>'initial_balance')::numeric,old.initial_balance,0);admin:=coalesce((p_payload->>'admin_fee')::numeric,old.admin_fee,0);
  rate:=CASE WHEN p_payload ? 'interest_rate' THEN (p_payload->>'interest_rate')::numeric ELSE old.interest_rate END;
  opening:=coalesce((p_payload->>'opening_date')::date,old.opening_date,public.book_today());typ:=coalesce(p_payload->>'type',old.type);nm:=btrim(coalesce(p_payload->>'name',old.name,''));
  PERFORM private.assert_money(bal);PERFORM private.assert_money(admin);PERFORM private.assert_date(opening);
  IF rate IS NOT NULL AND (rate::text IN('NaN','Infinity','-Infinity') OR rate<0 OR rate>10000 OR trunc(rate,4)<>rate) THEN RAISE EXCEPTION 'MAYLIS: Invalid interest rate.'; END IF;
  IF typ IS NULL OR typ NOT IN('bank','ewallet','cash','other') OR length(nm) NOT BETWEEN 1 AND 60 OR length(coalesce(p_payload->>'notes',''))>500 THEN RAISE EXCEPTION 'MAYLIS: Check the account name, type and notes.'; END IF;
  IF p_action='update' AND old.history_locked AND (bal<>old.initial_balance OR opening<>old.opening_date OR typ<>old.type) THEN RAISE EXCEPTION 'MAYLIS: Opening balance, opening date and account type are locked after the first entry. Use a dated balance correction.'; END IF;
  IF p_action='create' THEN
   INSERT INTO public.accounts(id,user_id,name,type,initial_balance,opening_date,institution_name,interest_enabled,interest_rate,admin_fee,notes)
   VALUES(result,u,nm,typ,bal,opening,nullif(btrim(p_payload->>'institution_name'),''),coalesce((p_payload->>'interest_enabled')::boolean,false),rate,admin,nullif(btrim(p_payload->>'notes'),''));
  ELSE
   UPDATE public.accounts SET name=nm,type=typ,initial_balance=bal,opening_date=opening,
    institution_name=CASE WHEN p_payload ? 'institution_name' THEN nullif(btrim(p_payload->>'institution_name'),'') ELSE institution_name END,
    interest_enabled=coalesce((p_payload->>'interest_enabled')::boolean,interest_enabled),interest_rate=rate,admin_fee=admin,
    notes=CASE WHEN p_payload ? 'notes' THEN nullif(btrim(p_payload->>'notes'),'') ELSE notes END,
    is_active=coalesce((p_payload->>'is_active')::boolean,is_active) WHERE id=result AND user_id=u;
  END IF;
  PERFORM private.assert_history(u,ARRAY[result]);
  SELECT to_jsonb(a) INTO fresh FROM public.accounts a WHERE id=result AND user_id=u;
 END IF;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state) VALUES(u,p_action||'_account',result,CASE WHEN p_action='create' THEN NULL ELSE to_jsonb(old) END,fresh);
 IF p_action='create' THEN INSERT INTO private.create_requests(user_id,request_id,operation,payload,result_id) VALUES(u,p_request_id,'account',p_payload,result);END IF;
 RETURN result;
END $$;
CREATE FUNCTION public.save_profile(p_full_name text,p_complete_onboarding boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL OR length(btrim(coalesce(p_full_name,''))) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'MAYLIS: Enter a name between 1 and 80 characters.'; END IF;
 IF p_complete_onboarding THEN
  PERFORM private.lock_member();
  IF NOT EXISTS(SELECT 1 FROM public.accounts WHERE user_id=u) THEN RAISE EXCEPTION 'MAYLIS: Add your first account to continue.'; END IF;
 END IF;
 UPDATE public.profiles SET full_name=btrim(p_full_name),onboarding_completed=onboarding_completed OR coalesce(p_complete_onboarding,false) WHERE user_id=u;
 IF NOT FOUND THEN RAISE EXCEPTION 'MAYLIS: Profile unavailable. Contact your purchase provider for account recovery.'; END IF;
END $$;
CREATE FUNCTION public.manage_category(p_action text,p_name text DEFAULT NULL,p_type text DEFAULT NULL,p_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; result uuid;
BEGIN
 u:=private.lock_member();
 IF p_action='create' THEN
  IF length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 60 OR p_type IS NULL OR p_type NOT IN('income','expense') THEN RAISE EXCEPTION 'MAYLIS: Enter a category name and type.'; END IF;
  IF EXISTS(SELECT 1 FROM public.categories WHERE (user_id=u OR user_id IS NULL) AND lower(name)=lower(btrim(p_name)) AND type=p_type) THEN RAISE EXCEPTION 'MAYLIS: This category already exists.'; END IF;
  INSERT INTO public.categories(user_id,name,type,is_default) VALUES(u,btrim(p_name),p_type,false) RETURNING id INTO result;
 ELSIF p_action='delete' THEN
  IF NOT EXISTS(SELECT 1 FROM public.categories WHERE id=p_id AND user_id=u AND NOT is_default) THEN RAISE EXCEPTION 'MAYLIS: Category not found.'; END IF;
  IF EXISTS(SELECT 1 FROM public.transactions WHERE category_id=p_id) THEN RAISE EXCEPTION 'MAYLIS: This category is used in history and cannot be deleted.'; END IF;
  DELETE FROM public.categories WHERE id=p_id AND user_id=u AND NOT is_default RETURNING id INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'MAYLIS: Category not found.'; END IF;
 ELSE RAISE EXCEPTION 'MAYLIS: Invalid category request.';END IF;
 RETURN result;
END $$;

-- Existing history is checked under the new rules; rollback, never auto-repair.
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT user_id,array_agg(id) ids FROM public.accounts GROUP BY user_id LOOP PERFORM private.assert_history(r.user_id,r.ids); END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.has_access() TO authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user(),public.calc_account_balance(uuid),public.provision_access(uuid,text,text),public.mutate_entry(text,text,jsonb,uuid,uuid),public.manage_account(text,jsonb,uuid,uuid),public.save_profile(text,boolean),public.manage_category(text,text,text,uuid),public.book_today() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.provision_access(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mutate_entry(text,text,jsonb,uuid,uuid),public.manage_account(text,jsonb,uuid,uuid),public.save_profile(text,boolean),public.manage_category(text,text,text,uuid),public.book_today() TO authenticated;
-- Close the previous dashboard until the next migration replaces it.
REVOKE EXECUTE ON FUNCTION public.dashboard_summary(date,date) FROM authenticated;
COMMIT;
