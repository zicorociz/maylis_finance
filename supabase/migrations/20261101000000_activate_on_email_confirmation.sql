-- Owner decision (2026-11-01): a confirmed email address activates membership.
--
-- !! SECURITY / BUSINESS NOTE !!
-- Migration 20260918000000 deliberately removed automatic activation because an
-- "active" flag could not prove a purchase. This migration restores automatic
-- activation, but ONLY once the user's email has been confirmed (for example by
-- entering the 6-digit signup code). Confirming an email proves control of an
-- inbox. It does NOT prove a purchase: from this point any person who can receive
-- email can create an active account. If purchases must gate access, replace this
-- with a trusted provisioning flow (e.g. a payment-provider webhook calling
-- public.provision_access with service_role) instead of applying this migration.
--
-- Safety properties kept from the hardened design:
--   * Unconfirmed sign-ups stay 'pending'.
--   * Only 'pending' -> 'active' is automatic. 'inactive' (paused) is never reopened.
--   * Only the NULL -> NOT NULL transition of email_confirmed_at activates, so
--     legacy accounts that were reset to 'pending' for review are NOT touched.
--   * Every automatic activation leaves a row in private.entitlement_events with a
--     unique reference ('email-verified:<user id>'), same audit trail as provision_access.
--   * Clients still cannot write profiles; both functions are SECURITY DEFINER with a
--     pinned search_path and are not executable by API roles.
--
-- To roll back: re-run the handle_new_user() definition from 20260918000000 and
-- DROP TRIGGER on_auth_user_email_confirmed ON auth.users.
BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s text := CASE WHEN NEW.email_confirmed_at IS NOT NULL THEN 'active' ELSE 'pending' END; n integer;
BEGIN
 INSERT INTO public.profiles(user_id,full_name,email,access_status)
 VALUES(NEW.id,left(NEW.raw_user_meta_data->>'full_name',80),NEW.email,s) ON CONFLICT(user_id) DO NOTHING;
 GET DIAGNOSTICS n = ROW_COUNT;
 -- Rows created already-confirmed (email confirmation switched off, admin-created users).
 IF n = 1 AND s = 'active' THEN
  INSERT INTO private.entitlement_events(user_id,previous_status,next_status,reference)
  VALUES(NEW.id,NULL,'active','email-verified:'||NEW.id) ON CONFLICT(reference) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.handle_email_confirmed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.profiles SET access_status='active' WHERE user_id=NEW.id AND access_status='pending';
 IF FOUND THEN
  INSERT INTO private.entitlement_events(user_id,previous_status,next_status,reference)
  VALUES(NEW.id,'pending','active','email-verified:'||NEW.id) ON CONFLICT(reference) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
 AFTER UPDATE OF email_confirmed_at ON auth.users
 FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
 EXECUTE FUNCTION public.handle_email_confirmed();

REVOKE ALL ON FUNCTION public.handle_new_user(), public.handle_email_confirmed() FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
