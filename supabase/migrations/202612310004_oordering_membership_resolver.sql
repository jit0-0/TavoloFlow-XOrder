-- Only the OORDERING API's server-side secret key can execute this membership resolver.
-- The function exposes no bridge-table access to browser roles.
CREATE OR REPLACE FUNCTION public.oordering_resolve_memberships(p_user_id uuid)
RETURNS TABLE (
    supabase_restaurant_id uuid,
    tavoloflow_restaurant_id uuid,
    tavoloflow_user_id uuid,
    membership_role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, tavoloflow
AS $function$
    SELECT
        membership.restaurant_id,
        restaurant_link.tavoloflow_restaurant_id,
        user_link.tavoloflow_user_id,
        membership.role
    FROM public.restaurant_memberships AS membership
    INNER JOIN tavoloflow.xorder_restaurant_links AS restaurant_link
        ON restaurant_link.xorder_restaurant_id = membership.restaurant_id
    INNER JOIN tavoloflow.xorder_user_links AS user_link
        ON user_link.supabase_user_id = membership.user_id
       AND user_link.xorder_restaurant_id = membership.restaurant_id
    WHERE membership.user_id = p_user_id
      AND membership.status = 'active'
      AND membership.role IN ('owner', 'manager', 'staff');
$function$;

REVOKE ALL ON FUNCTION public.oordering_resolve_memberships(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oordering_resolve_memberships(uuid) TO service_role;
