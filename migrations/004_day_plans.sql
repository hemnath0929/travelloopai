-- Saved day plans are independent of existing AI itinerary and expense records.
BEGIN;
CREATE TABLE IF NOT EXISTS public.day_plans (
    trip_id BIGINT NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    plan_date DATE NOT NULL,
    plan JSONB NOT NULL CHECK (jsonb_typeof(plan) = 'object' AND octet_length(plan::text) <= 65536
        AND plan->>'plan_date' IS NOT NULL AND plan->>'plan_date' = plan_date::text),
    completed JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(completed) = 'array' AND jsonb_array_length(completed) <= 7 AND octet_length(completed::text) <= 1024),
    PRIMARY KEY (trip_id,plan_date)
);
ALTER TABLE public.day_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.day_plans FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.day_plans TO authenticated;
DROP POLICY IF EXISTS day_plan_owner_allow ON public.day_plans;
DROP POLICY IF EXISTS day_plan_owner_guard ON public.day_plans;
CREATE POLICY day_plan_owner_allow ON public.day_plans AS PERMISSIVE FOR ALL TO authenticated
USING (EXISTS(SELECT 1 FROM public.trips p WHERE p.id=day_plans.trip_id AND p.user_id=auth.uid()))
WITH CHECK (EXISTS(SELECT 1 FROM public.trips p WHERE p.id=day_plans.trip_id AND p.user_id=auth.uid() AND day_plans.plan_date BETWEEN p.start_date AND p.end_date));
CREATE POLICY day_plan_owner_guard ON public.day_plans AS RESTRICTIVE FOR ALL TO authenticated
USING (EXISTS(SELECT 1 FROM public.trips p WHERE p.id=day_plans.trip_id AND p.user_id=auth.uid()))
WITH CHECK (EXISTS(SELECT 1 FROM public.trips p WHERE p.id=day_plans.trip_id AND p.user_id=auth.uid() AND day_plans.plan_date BETWEEN p.start_date AND p.end_date));
COMMIT;
