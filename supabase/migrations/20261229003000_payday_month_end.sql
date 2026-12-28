-- Paydays on the 29th, 30th and 31st. In a shorter month the period starts on its last day.
-- Extends the payday range from 1-28 to 1-31; no money, balance or stored setting changes.
-- Safe to run more than once.
BEGIN;

ALTER TABLE public.money_profiles DROP CONSTRAINT IF EXISTS money_profiles_payday_valid;
ALTER TABLE public.money_profiles ADD CONSTRAINT money_profiles_payday_valid CHECK(payday BETWEEN 1 AND 31);

-- src/lib/pockets.ts mirrors this; tests/pocket-periods.json holds the cases both must pass.
CREATE OR REPLACE FUNCTION private.pocket_period(d date,dom integer,OUT period_start date,OUT period_end date,OUT days_left integer)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 WITH m AS (
  SELECT g,(date_trunc('month',d::timestamp)+make_interval(months=>g))::date f FROM generate_series(-1,1) g
 ),pay AS (
  SELECT g,f+least(coalesce(dom,1),(f+interval '1 month')::date-f)-1 AS pay_day FROM m
 ),span AS (
  SELECT max(pay_day) FILTER(WHERE pay_day<=d) s,min(pay_day) FILTER(WHERE pay_day>d) n FROM pay
 )
 SELECT s,n-1,n-d FROM span
$$;
REVOKE ALL ON FUNCTION private.pocket_period(date,integer) FROM PUBLIC,anon,authenticated,service_role;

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
   IF jsonb_typeof(v)<>'number' OR (v#>>'{}') !~ '^([1-9]|[12][0-9]|3[01])$' THEN RAISE EXCEPTION 'MAYLIS: Choose a payday from 1 to 31.'; END IF;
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
COMMIT;
