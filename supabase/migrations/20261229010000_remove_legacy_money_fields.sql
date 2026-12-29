-- Clean-up after virtual pockets: removes the settings, table and functions that the app no
-- longer uses.
--
-- RUN THIS LAST: only after the new app is live in production. The previous app still calls
-- these functions and stops loading its money cards once they are gone. The columns and their
-- values are deleted for good, so take a backup first.
--
-- Accounts, entries, balances and pockets are not changed. Safe to run more than once.
-- Do not run 20261229000000 or 20261229003000 again after this one.
BEGIN;

DO $$ BEGIN
 IF to_regclass('public.pocket_moves') IS NULL OR to_regprocedure('public.pocket_summary()') IS NULL
  OR (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='money_profiles_payday_valid' AND conrelid='public.money_profiles'::regclass) NOT LIKE '%31%' THEN
  RAISE EXCEPTION 'Run 20261229000000_virtual_pockets and 20261229003000_payday_month_end first.';
 END IF;
END $$;

-- Members who tagged accounts in the previous app after the pocket migration ran, and have no
-- pockets yet, keep that choice. Same rule as before: investment accounts become savings.
DO $$ BEGIN
 IF to_regclass('public.account_purposes') IS NOT NULL THEN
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
 END IF;
END $$;

DROP FUNCTION IF EXISTS public.money_health_snapshot();
DROP FUNCTION IF EXISTS public.set_account_purpose(uuid,text);
DROP TABLE IF EXISTS public.account_purposes;
ALTER TABLE public.money_profiles DROP COLUMN IF EXISTS risk_profile;
ALTER TABLE public.money_profiles DROP COLUMN IF EXISTS horizon;
ALTER TABLE public.money_profiles DROP COLUMN IF EXISTS has_high_interest_debt;

CREATE OR REPLACE FUNCTION public.save_money_profile(p_payload jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid; k text; v jsonb; old public.money_profiles%ROWTYPE; nxt public.money_profiles%ROWTYPE;
BEGIN
 u:=private.lock_member();
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
 FOR k,v IN SELECT * FROM jsonb_each(p_payload) LOOP
  IF k NOT IN ('dependents_profile','manual_monthly_expense','custom_multiplier','manual_ef_target','payday') THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  CONTINUE WHEN v='null'::jsonb;
  IF k IN ('custom_multiplier','manual_ef_target','payday') AND NOT private.is_pro(u) THEN RAISE EXCEPTION 'MAYLIS: This setting is a Lifetime Pro feature.'; END IF;
  IF k IN ('manual_monthly_expense','manual_ef_target') THEN
   IF jsonb_typeof(v)<>'string' OR (v#>>'{}') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' THEN RAISE EXCEPTION 'MAYLIS: Enter a valid amount with at most two decimal places.'; END IF;
   PERFORM private.assert_money((v#>>'{}')::numeric,false,false);
  ELSIF k='custom_multiplier' THEN
   IF jsonb_typeof(v)<>'number' OR (v#>>'{}') NOT IN ('3','6','9','12') THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.'; END IF;
  ELSIF k='payday' THEN
   IF jsonb_typeof(v)<>'number' OR (v#>>'{}') !~ '^([1-9]|[12][0-9]|3[01])$' THEN RAISE EXCEPTION 'MAYLIS: Choose a payday from 1 to 31.'; END IF;
  ELSIF jsonb_typeof(v)<>'string' OR (v#>>'{}') NOT IN ('single','supporting','family','irregular')
  THEN RAISE EXCEPTION 'MAYLIS: Invalid money settings.';
  END IF;
 END LOOP;

 SELECT * INTO old FROM public.money_profiles WHERE user_id=u;
 nxt:=old;
 nxt.user_id:=u;
 IF p_payload ? 'dependents_profile' THEN nxt.dependents_profile:=p_payload->>'dependents_profile'; END IF;
 IF p_payload ? 'manual_monthly_expense' THEN nxt.manual_monthly_expense:=(p_payload->>'manual_monthly_expense')::numeric; END IF;
 IF p_payload ? 'custom_multiplier' THEN nxt.custom_multiplier:=(p_payload->>'custom_multiplier')::smallint; END IF;
 IF p_payload ? 'manual_ef_target' THEN nxt.manual_ef_target:=(p_payload->>'manual_ef_target')::numeric; END IF;
 IF p_payload ? 'payday' THEN nxt.payday:=(p_payload->>'payday')::smallint; END IF;
 IF old.user_id IS NOT NULL AND to_jsonb(old)-'updated_at'=to_jsonb(nxt)-'updated_at' THEN RETURN; END IF;
 nxt.updated_at:=now();
 INSERT INTO public.money_profiles SELECT nxt.*
 ON CONFLICT(user_id) DO UPDATE SET dependents_profile=excluded.dependents_profile,manual_monthly_expense=excluded.manual_monthly_expense,
  custom_multiplier=excluded.custom_multiplier,manual_ef_target=excluded.manual_ef_target,
  payday=excluded.payday,updated_at=excluded.updated_at;
 INSERT INTO private.financial_events(user_id,operation,resource_id,before_state,after_state)
 VALUES(u,'save_money_profile',u,CASE WHEN old.user_id IS NULL THEN NULL ELSE to_jsonb(old) END,to_jsonb(nxt));
END $$;
COMMIT;
