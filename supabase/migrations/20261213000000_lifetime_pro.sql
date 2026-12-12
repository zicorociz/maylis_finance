-- Step 3: Lifetime Pro entitlement (one-time purchase).
-- Plan is a server-side fact on public.profiles.plan. Only the trusted
-- service_role path (public.grant_pro, called by the payment webhook) can set it;
-- browsers can only read it. Limits are enforced in PostgreSQL, never in the UI.
--  * Free: up to 3 accounts (archived accounts count), no automatic monthly admin-fee
--    schedules, bank-fee leak report limited to the current month total.
--  * Pro: everything, unlimited accounts.
-- Every profile that exists when this migration runs is grandfathered to Pro with an
-- audit record (source 'grandfather'); later signups start on Free.
BEGIN;

ALTER TABLE public.profiles ADD COLUMN plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro'));

CREATE TABLE private.plan_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 plan text NOT NULL CHECK (plan='pro'),
 source text NOT NULL CHECK (source IN ('grandfather','payment','manual')),
 reference text NOT NULL UNIQUE CHECK (length(btrim(reference)) BETWEEN 3 AND 200),
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.plan_grants FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.plan_grants TO service_role;

INSERT INTO private.plan_grants(user_id,plan,source,reference)
 SELECT user_id,'pro','grandfather','grandfather:'||user_id FROM public.profiles;
UPDATE public.profiles SET plan='pro';

CREATE FUNCTION private.is_pro(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=p_user AND plan='pro')
$$;

CREATE FUNCTION public.grant_pro(p_user_id uuid,p_reference text,p_source text DEFAULT 'payment') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE g private.plan_grants%ROWTYPE;
BEGIN
 IF p_user_id IS NULL OR p_source IS NULL OR p_source NOT IN('payment','manual') OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'Invalid plan grant request'; END IF;
 INSERT INTO public.profiles(user_id,email,access_status) SELECT id,email,'pending' FROM auth.users WHERE id=p_user_id ON CONFLICT(user_id) DO NOTHING;
 PERFORM 1 FROM public.profiles WHERE user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown user'; END IF;
 SELECT * INTO g FROM private.plan_grants WHERE reference=p_reference;
 IF FOUND THEN
  IF g.user_id<>p_user_id THEN RAISE EXCEPTION 'Plan grant reference already used'; END IF;
  RETURN;
 END IF;
 INSERT INTO private.plan_grants(user_id,plan,source,reference) VALUES(p_user_id,'pro',p_source,p_reference);
 UPDATE public.profiles SET plan='pro' WHERE user_id=p_user_id;
END $$;
REVOKE ALL ON FUNCTION public.grant_pro(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.grant_pro(uuid,text,text) TO service_role;

-- Free account limit. manage_account holds the per-member lock (lock_member), so
-- counting here cannot race with a concurrent create.
CREATE FUNCTION private.enforce_free_account_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT private.is_pro(NEW.user_id) AND (SELECT count(*) FROM public.accounts WHERE user_id=NEW.user_id)>=3 THEN
  RAISE EXCEPTION 'MAYLIS: The Free plan allows up to 3 accounts, including archived ones. Upgrade to Lifetime Pro for unlimited accounts.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accounts_free_limit BEFORE INSERT ON public.accounts FOR EACH ROW EXECUTE FUNCTION private.enforce_free_account_limit();

-- Automatic monthly admin fees are Pro.
CREATE FUNCTION private.enforce_pro_fee_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT private.is_pro(NEW.user_id) THEN
  RAISE EXCEPTION 'MAYLIS: Automatic monthly admin fees are a Lifetime Pro feature.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fee_schedules_pro_only BEFORE INSERT ON public.account_fee_schedules FOR EACH ROW EXECUTE FUNCTION private.enforce_pro_fee_schedule();

-- Leak report: the full computation moves to private; the public entry point decides
-- what each plan may see. Free gets only the current-month total (no per-bank or
-- per-channel detail, no projection) and the response says it is locked.
ALTER FUNCTION public.fee_leak_report(date,date,uuid) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.fee_leak_report(date,date,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fee_leak_report(p_from date,p_through date,p_account_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u uuid:=auth.uid(); today date:=public.book_today(); r jsonb;
BEGIN
 IF NOT private.has_access() THEN RAISE EXCEPTION 'MAYLIS: Active access is required.' USING ERRCODE='42501'; END IF;
 IF private.is_pro(u) THEN
  RETURN private.fee_leak_report(p_from,p_through,p_account_id)||jsonb_build_object('locked',false);
 END IF;
 r:=private.fee_leak_report(private.month_start(today),today,p_account_id);
 RETURN jsonb_build_object('from',r->'from','to',r->'to','as_of',r->'as_of','account_id',r->'account_id',
  'total',r->'total','interest_tax',r->'interest_tax','by_bank','[]'::jsonb,'by_kind','[]'::jsonb,'projection',NULL,'locked',true);
END $$;
REVOKE ALL ON FUNCTION public.fee_leak_report(date,date,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fee_leak_report(date,date,uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.is_pro(uuid),private.enforce_free_account_limit(),private.enforce_pro_fee_schedule() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
