CREATE TABLE roles (
    name text PRIMARY KEY CHECK (name IN ('admin','editor','manager'))
);
INSERT INTO roles(name) VALUES ('admin'), ('editor'), ('manager');

CREATE TABLE staff_users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,40}$'),
    password_hash text NOT NULL CHECK (length(password_hash) = 60),
    role text NOT NULL REFERENCES roles(name),
    active boolean NOT NULL DEFAULT true,
    auth_revision bigint NOT NULL DEFAULT 1 CHECK (auth_revision > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_active_admin ON staff_users(id) WHERE active AND role='admin';

CREATE TABLE staff_sessions (
    digest bytea PRIMARY KEY CHECK (octet_length(digest) = 32),
    user_id bigint NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
    auth_revision bigint NOT NULL,
    csrf_token text NOT NULL CHECK (length(csrf_token) = 43),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at)
);
CREATE INDEX staff_sessions_user ON staff_sessions(user_id);
CREATE INDEX staff_sessions_expires ON staff_sessions(expires_at);

ALTER TABLE audit_logs ADD COLUMN actor_user_id bigint REFERENCES staff_users(id) ON DELETE SET NULL;
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (action IN ('create','update','delete','publish','archive','login','logout','password_change'));
CREATE INDEX audit_staff_events ON audit_logs(actor_user_id,id DESC) WHERE actor_user_id IS NOT NULL;
