-- Preserve supplied trip inputs. Existing records remain untouched (NULL = unknown).
BEGIN;
ALTER TABLE public.trips
    ADD COLUMN IF NOT EXISTS origin TEXT,
    ADD COLUMN IF NOT EXISTS transport_mode TEXT,
    ADD COLUMN IF NOT EXISTS ai_prompt TEXT,
    ADD COLUMN IF NOT EXISTS total_budget BIGINT CHECK (total_budget BETWEEN 0 AND 1000000000),
    ADD COLUMN IF NOT EXISTS adults INTEGER CHECK (adults BETWEEN 1 AND 50),
    ADD COLUMN IF NOT EXISTS children INTEGER CHECK (children BETWEEN 0 AND 50);
COMMIT;
