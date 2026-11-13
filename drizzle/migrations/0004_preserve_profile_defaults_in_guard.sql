CREATE OR REPLACE FUNCTION public.guard_profile_privileged_fields() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
IF auth.role()='service_role' OR public.has_role(auth.uid(),'admin'::public.app_role) THEN RETURN NEW; END IF;
IF TG_OP='INSERT' THEN
 IF COALESCE(NEW.verified,false) OR NEW.stripe_account_id IS NOT NULL OR COALESCE(NEW.stripe_account_ready,false) OR NEW.suspended_at IS NOT NULL OR COALESCE(NEW.rating,5) <> 5 OR COALESCE(NEW.rating_count,0) <> 0 THEN RAISE EXCEPTION 'Protected profile fields' USING ERRCODE='42501'; END IF;
ELSE
 IF NEW.verified IS DISTINCT FROM OLD.verified OR NEW.stripe_account_id IS DISTINCT FROM OLD.stripe_account_id OR NEW.stripe_account_ready IS DISTINCT FROM OLD.stripe_account_ready OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at OR NEW.rating IS DISTINCT FROM OLD.rating OR NEW.rating_count IS DISTINCT FROM OLD.rating_count THEN RAISE EXCEPTION 'Protected profile fields' USING ERRCODE='42501'; END IF;
END IF; RETURN NEW; END $$;