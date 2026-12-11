-- Creates separate databases inside the PostgreSQL 16 instance so OpenFGA
-- and Langfuse stay cleanly isolated from the core TeamVault relational schema.
SELECT 'CREATE DATABASE openfga'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'openfga')\gexec

SELECT 'CREATE DATABASE langfuse'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'langfuse')\gexec
