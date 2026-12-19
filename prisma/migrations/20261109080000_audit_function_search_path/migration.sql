-- Pin the trigger function's search_path so it cannot be redirected by a
-- caller's settings (Supabase security advisor lint 0011).
ALTER FUNCTION "audit_log_append_only"() SET search_path = '';
