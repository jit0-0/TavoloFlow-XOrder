-- Private canonical application schema for OORDERING.
-- Existing public tables are deliberately preserved.

CREATE SCHEMA IF NOT EXISTS oordering_app;

REVOKE ALL ON SCHEMA oordering_app
FROM PUBLIC, anon, authenticated;

GRANT USAGE, CREATE ON SCHEMA oordering_app TO postgres;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres
IN SCHEMA oordering_app
REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres
IN SCHEMA oordering_app
REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;

COMMENT ON SCHEMA oordering_app IS
'Private canonical application database schema for OORDERING EF Core';
