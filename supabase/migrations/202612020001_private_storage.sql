BEGIN;

CREATE SCHEMA twofinance_private;
REVOKE ALL ON SCHEMA twofinance_private FROM PUBLIC;

CREATE TABLE twofinance_private.app_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  payload jsonb NOT NULL,
  CONSTRAINT valid_collections CHECK (
    jsonb_typeof(payload) = 'object'
    AND payload ?& ARRAY['users', 'sessions', 'spaces', 'accounts', 'categories',
                         'transactions', 'caixinhas', 'budgets', 'categoryRules']
    AND jsonb_typeof(payload->'users') = 'array'
    AND jsonb_typeof(payload->'sessions') = 'array'
    AND jsonb_typeof(payload->'spaces') = 'array'
    AND jsonb_typeof(payload->'accounts') = 'array'
    AND jsonb_typeof(payload->'categories') = 'array'
    AND jsonb_typeof(payload->'transactions') = 'array'
    AND jsonb_typeof(payload->'caixinhas') = 'array'
    AND jsonb_typeof(payload->'budgets') = 'array'
    AND jsonb_typeof(payload->'categoryRules') = 'array'
    AND (NOT payload ? 'idempotency' OR jsonb_typeof(payload->'idempotency') = 'object')
    AND NOT jsonb_path_exists(payload, '$.sessions[*] ? (exists(@.token) || !(exists(@.tokenHash)) || !(@.tokenHash.type() == "string") || !(@.tokenHash like_regex "^[a-f0-9]{64}$"))')
  )
);

ALTER TABLE twofinance_private.app_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE twofinance_private.app_state FROM PUBLIC;

DO $$
DECLARE
  role_name text;
BEGIN
  FOR role_name IN
    SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA twofinance_private FROM %I', role_name);
    EXECUTE format('REVOKE ALL ON TABLE twofinance_private.app_state FROM %I', role_name);
  END LOOP;
END
$$;

COMMIT;
