BEGIN;

REVOKE ALL ON SCHEMA twofinance_private FROM twofinance_app;
REVOKE ALL ON TABLE twofinance_private.app_state FROM twofinance_app;
GRANT USAGE ON SCHEMA twofinance_private TO twofinance_app;
GRANT SELECT, UPDATE ON TABLE twofinance_private.app_state TO twofinance_app;

CREATE POLICY app_state_read ON twofinance_private.app_state
  FOR SELECT TO twofinance_app USING (singleton);

CREATE POLICY app_state_write ON twofinance_private.app_state
  FOR UPDATE TO twofinance_app USING (singleton) WITH CHECK (singleton);

COMMIT;
