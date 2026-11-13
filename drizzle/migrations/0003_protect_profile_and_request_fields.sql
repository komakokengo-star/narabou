CREATE OR REPLACE FUNCTION public.guard_profile_privileged_fields() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF auth.role() = 'service_role' OR public.has_role(auth.uid(), 'admin'::public.app_role) THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
  IF COALESCE(NEW.verified,false) OR NEW.stripe_account_id IS NOT NULL OR COALESCE(NEW.stripe_account_ready,false) OR NEW.suspended_at IS NOT NULL OR COALESCE(NEW.rating,0) <> 0 OR COALESCE(NEW.rating_count,0) <> 0 THEN RAISE EXCEPTION 'Protected profile fields' USING ERRCODE='42501'; END IF;
 ELSE
  IF NEW.verified IS DISTINCT FROM OLD.verified OR NEW.stripe_account_id IS DISTINCT FROM OLD.stripe_account_id OR NEW.stripe_account_ready IS DISTINCT FROM OLD.stripe_account_ready OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at OR NEW.rating IS DISTINCT FROM OLD.rating OR NEW.rating_count IS DISTINCT FROM OLD.rating_count THEN RAISE EXCEPTION 'Protected profile fields' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_profile_privileged_fields() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.guard_profile_privileged_fields() TO service_role;
CREATE TRIGGER guard_profile_privileged_fields BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_fields();
CREATE POLICY "profiles update admin" ON public.profiles FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(),'admin'::public.app_role));
CREATE OR REPLACE FUNCTION public.guard_request_pricing() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF auth.role()='service_role' OR public.has_role(auth.uid(),'admin'::public.app_role) THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.estimated_wait_minutes IS NULL OR NEW.estimated_wait_minutes < 1 OR NEW.estimated_wait_minutes > 1440 THEN RAISE EXCEPTION 'Invalid wait minutes' USING ERRCODE='22023'; END IF;
  NEW.base_fee:=500; NEW.time_fee:=ceil(greatest(0,NEW.estimated_wait_minutes-10)::numeric/10)::integer*100;
  NEW.peak_fee:=0; NEW.is_peak:=false; NEW.extra_fee:=0; NEW.total_fee:=NEW.base_fee+NEW.time_fee; NEW.status:='open';
 ELSE
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.base_fee IS DISTINCT FROM OLD.base_fee OR NEW.time_fee IS DISTINCT FROM OLD.time_fee OR NEW.peak_fee IS DISTINCT FROM OLD.peak_fee OR NEW.extra_fee IS DISTINCT FROM OLD.extra_fee OR NEW.total_fee IS DISTINCT FROM OLD.total_fee THEN RAISE EXCEPTION 'Protected request pricing' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_request_pricing() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.guard_request_pricing() TO service_role;
CREATE TRIGGER guard_request_pricing BEFORE INSERT OR UPDATE ON public.requests FOR EACH ROW EXECUTE FUNCTION public.guard_request_pricing();
COMMENT ON FUNCTION public.guard_request_pricing() IS 'Compute prices on new client requests and protect stored fees; existing requests retain historical prices.';