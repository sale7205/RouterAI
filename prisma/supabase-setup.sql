-- One-time Supabase setup for Router, run once in the Supabase SQL editor as
-- `postgres` (already done for project vcxudyphmzkwhvshyskf).
--
-- Creates a dedicated login with no admin rights and a schema that Supabase's
-- public Data API does not expose, so the anon/authenticated API keys can
-- never reach the app's tables. Replace the password with your own
-- (e.g. `openssl rand -hex 24`) and never commit it.

create role router_app with login password 'CHANGE-ME'
  nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit;
grant router_app to postgres;            -- lets postgres hand the schema over

create schema router authorization router_app;
revoke all on schema router from public;

alter role router_app set search_path = router;
alter role router_app set statement_timeout = '30s';
alter role router_app set idle_in_transaction_session_timeout = '60s';

-- Then point the app at it (shared pooler, IPv4):
--   DATABASE_URL=postgresql://router_app.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require&schema=router
-- and create the tables with:  npm run db:deploy
--
-- To rotate the password later:
--   alter role router_app with password '<new password>';
