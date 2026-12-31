-- OORDERING self-service provisioning: one atomic Supabase-side transaction.
-- The API creates its local records first, then calls this function with stable IDs.
CREATE TABLE IF NOT EXISTS tavoloflow.oordering_provisioning_requests (
    idempotency_key uuid PRIMARY KEY,
    supabase_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    supabase_restaurant_id uuid NOT NULL UNIQUE REFERENCES public.restaurants(id) ON DELETE CASCADE,
    tavoloflow_restaurant_id uuid NOT NULL UNIQUE,
    tavoloflow_user_id uuid NOT NULL UNIQUE,
    request_fingerprint text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE tavoloflow.oordering_provisioning_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tavoloflow.oordering_provisioning_requests
    FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tavoloflow.oordering_provisioning_requests TO service_role;

CREATE OR REPLACE FUNCTION public.oordering_provision_restaurant(
    p_idempotency_key uuid,
    p_supabase_user_id uuid,
    p_tavoloflow_restaurant_id uuid,
    p_tavoloflow_user_id uuid,
    p_name text,
    p_slug text,
    p_phone text,
    p_address text
)
RETURNS TABLE (
    supabase_restaurant_id uuid,
    tavoloflow_restaurant_id uuid,
    tavoloflow_user_id uuid,
    was_existing boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, tavoloflow, auth
AS $function$
DECLARE
    v_restaurant_id uuid;
    v_fingerprint text;
    v_existing tavoloflow.oordering_provisioning_requests%ROWTYPE;
    v_email_confirmed_at timestamptz;
BEGIN
    IF p_idempotency_key IS NULL OR p_supabase_user_id IS NULL
       OR p_tavoloflow_restaurant_id IS NULL OR p_tavoloflow_user_id IS NULL THEN
        RAISE EXCEPTION 'Required provisioning identifiers are missing' USING ERRCODE = '22023';
    END IF;

    IF length(trim(coalesce(p_name, ''))) < 2 OR length(trim(p_name)) > 120 THEN
        RAISE EXCEPTION 'Restaurant name must be between 2 and 120 characters' USING ERRCODE = '22023';
    END IF;
    IF p_slug IS NULL OR p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9] THEN
        RAISE EXCEPTION 'Restaurant URL slug must be 3-40 lowercase letters, digits or hyphens' USING ERRCODE = '22023';
    END IF;
    IF p_phone IS NOT NULL AND length(p_phone) > 40 THEN
        RAISE EXCEPTION 'Phone number is too long' USING ERRCODE = '22023';
    END IF;
    IF p_address IS NOT NULL AND length(p_address) > 500 THEN
        RAISE EXCEPTION 'Address is too long' USING ERRCODE = '22023';
    END IF;

    SELECT u.email_confirmed_at INTO v_email_confirmed_at
    FROM auth.users AS u
    WHERE u.id = p_supabase_user_id;

    IF NOT FOUND OR v_email_confirmed_at IS NULL THEN
        RAISE EXCEPTION 'A verified email account is required' USING ERRCODE = '42501';
    END IF;

    v_fingerprint := md5(
        lower(trim(p_name)) || '|' || p_slug || '|' ||
        coalesce(trim(p_phone), '') || '|' || coalesce(trim(p_address), '') || '|' ||
        p_tavoloflow_restaurant_id::text || '|' || p_tavoloflow_user_id::text
    );

    PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));

    SELECT * INTO v_existing
    FROM tavoloflow.oordering_provisioning_requests AS r
    WHERE r.idempotency_key = p_idempotency_key;

    IF FOUND THEN
        IF v_existing.supabase_user_id <> p_supabase_user_id
           OR v_existing.request_fingerprint <> v_fingerprint THEN
            RAISE EXCEPTION 'Idempotency key was already used for a different request' USING ERRCODE = '22023';
        END IF;
        RETURN QUERY SELECT v_existing.supabase_restaurant_id,
                            v_existing.tavoloflow_restaurant_id,
                            v_existing.tavoloflow_user_id, true;
        RETURN;
    END IF;

    -- The current schema intentionally permits one restaurant per owner.
    INSERT INTO public.restaurants (
        owner_id, name, slug, whatsapp, phone, address, currency, currency_code,
        timezone, country_code, tables, is_published, description, opening_hours
    )
    VALUES (
        p_supabase_user_id, trim(p_name), p_slug, coalesce(trim(p_phone), ''),
        nullif(trim(p_phone), ''), nullif(trim(p_address), ''),
        'Rs', 'NPR', 'Asia/Kathmandu', 'NP', 10, false, '', '{}'::jsonb
    )
    RETURNING id INTO v_restaurant_id;

    INSERT INTO tavoloflow.xorder_restaurant_links (
        xorder_restaurant_id, tavoloflow_restaurant_id
    ) VALUES (v_restaurant_id, p_tavoloflow_restaurant_id);

    INSERT INTO tavoloflow.xorder_user_links (
        supabase_user_id, xorder_restaurant_id, tavoloflow_user_id
    ) VALUES (p_supabase_user_id, v_restaurant_id, p_tavoloflow_user_id);

    INSERT INTO tavoloflow.oordering_provisioning_requests (
        idempotency_key, supabase_user_id, supabase_restaurant_id,
        tavoloflow_restaurant_id, tavoloflow_user_id, request_fingerprint
    ) VALUES (
        p_idempotency_key, p_supabase_user_id, v_restaurant_id,
        p_tavoloflow_restaurant_id, p_tavoloflow_user_id, v_fingerprint
    );

    -- Existing AFTER INSERT triggers create owner membership and the 14-day trial.
    RETURN QUERY SELECT v_restaurant_id, p_tavoloflow_restaurant_id,
                        p_tavoloflow_user_id, false;
END;
$function$;

REVOKE ALL ON FUNCTION public.oordering_provision_restaurant(
    uuid, uuid, uuid, uuid, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oordering_provision_restaurant(
    uuid, uuid, uuid, uuid, text, text, text, text
) TO service_role;
 THEN
        RAISE EXCEPTION 'Restaurant URL slug is invalid' USING ERRCODE = '22023';
    END IF;
    IF p_phone IS NOT NULL AND length(p_phone) > 40 THEN
        RAISE EXCEPTION 'Phone number is too long' USING ERRCODE = '22023';
    END IF;
    IF p_address IS NOT NULL AND length(p_address) > 500 THEN
        RAISE EXCEPTION 'Address is too long' USING ERRCODE = '22023';
    END IF;

    SELECT u.email_confirmed_at INTO v_email_confirmed_at
    FROM auth.users AS u
    WHERE u.id = p_supabase_user_id;

    IF NOT FOUND OR v_email_confirmed_at IS NULL THEN
        RAISE EXCEPTION 'A verified email account is required' USING ERRCODE = '42501';
    END IF;

    v_fingerprint := md5(
        lower(trim(p_name)) || '|' || p_slug || '|' ||
        coalesce(trim(p_phone), '') || '|' || coalesce(trim(p_address), '') || '|' ||
        p_tavoloflow_restaurant_id::text || '|' || p_tavoloflow_user_id::text
    );

    PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));

    SELECT * INTO v_existing
    FROM tavoloflow.oordering_provisioning_requests AS r
    WHERE r.idempotency_key = p_idempotency_key;

    IF FOUND THEN
        IF v_existing.supabase_user_id <> p_supabase_user_id
           OR v_existing.request_fingerprint <> v_fingerprint THEN
            RAISE EXCEPTION 'Idempotency key was already used for a different request' USING ERRCODE = '22023';
        END IF;
        RETURN QUERY SELECT v_existing.supabase_restaurant_id,
                            v_existing.tavoloflow_restaurant_id,
                            v_existing.tavoloflow_user_id, true;
        RETURN;
    END IF;

    -- The current schema intentionally permits one restaurant per owner.
    INSERT INTO public.restaurants (
        owner_id, name, slug, whatsapp, phone, address, currency, currency_code,
        timezone, country_code, tables, is_published, description, opening_hours
    )
    VALUES (
        p_supabase_user_id, trim(p_name), p_slug, coalesce(trim(p_phone), ''),
        nullif(trim(p_phone), ''), nullif(trim(p_address), ''),
        'Rs', 'NPR', 'Asia/Kathmandu', 'NP', 10, false, '', '{}'::jsonb
    )
    RETURNING id INTO v_restaurant_id;

    INSERT INTO tavoloflow.xorder_restaurant_links (
        xorder_restaurant_id, tavoloflow_restaurant_id
    ) VALUES (v_restaurant_id, p_tavoloflow_restaurant_id);

    INSERT INTO tavoloflow.xorder_user_links (
        supabase_user_id, xorder_restaurant_id, tavoloflow_user_id
    ) VALUES (p_supabase_user_id, v_restaurant_id, p_tavoloflow_user_id);

    INSERT INTO tavoloflow.oordering_provisioning_requests (
        idempotency_key, supabase_user_id, supabase_restaurant_id,
        tavoloflow_restaurant_id, tavoloflow_user_id, request_fingerprint
    ) VALUES (
        p_idempotency_key, p_supabase_user_id, v_restaurant_id,
        p_tavoloflow_restaurant_id, p_tavoloflow_user_id, v_fingerprint
    );

    -- Existing AFTER INSERT triggers create owner membership and the 14-day trial.
    RETURN QUERY SELECT v_restaurant_id, p_tavoloflow_restaurant_id,
                        p_tavoloflow_user_id, false;
END;
$function$;

REVOKE ALL ON FUNCTION public.oordering_provision_restaurant(
    uuid, uuid, uuid, uuid, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oordering_provision_restaurant(
    uuid, uuid, uuid, uuid, text, text, text, text
) TO service_role;
