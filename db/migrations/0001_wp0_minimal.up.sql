-- 0001_wp0_minimal: the smallest schema that proves WP0 (identity, membership, audit, worker lease).
-- The full Flux Core schema is migration 0002 in WP1. All rows are synthetic in dev and CI.
-- Project-scoped tables carry project_id and reference other project-scoped rows with composite
-- keys (project_id, id), so a row can never point at another project's data.

CREATE TABLE programme (
  programme_id  text PRIMARY KEY,
  code          text NOT NULL UNIQUE,
  name          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project (
  project_id    text PRIMARY KEY,
  programme_id  text NOT NULL REFERENCES programme (programme_id),
  code          text NOT NULL,
  name          text NOT NULL,
  -- solo: one person holds every role; team: roles held by different people (design pack, operating modes).
  operating_mode text NOT NULL DEFAULT 'solo' CHECK (operating_mode IN ('solo', 'team')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (programme_id, code)
);

-- A user is identified by the Entra object ID (oid claim) of the tenant Flux is configured for.
CREATE TABLE membership (
  project_id    text NOT NULL REFERENCES project (project_id),
  user_oid      text NOT NULL,
  display_name  text,
  role          text NOT NULL CHECK (role IN ('admin', 'member')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_oid)
);

-- Which worker identity (Entra client ID of the worker app) may take jobs for which project.
CREATE TABLE worker_grant (
  project_id    text NOT NULL REFERENCES project (project_id),
  worker_id     text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, worker_id)
);

-- Every denial, and every sensitive allowed action. Never holds transcript or proposal text.
CREATE TABLE audit_event (
  audit_id       bigserial PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  actor_type     text NOT NULL CHECK (actor_type IN ('user', 'worker', 'anonymous', 'system')),
  actor_id       text,
  action         text NOT NULL,
  outcome        text NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  reason         text,
  project_id     text REFERENCES project (project_id),
  correlation_id text,
  detail         jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_event_project_at ON audit_event (project_id, at DESC);

-- WP0 fixture job: proves the worker lease contract end to end with a fixed synthetic prompt.
CREATE TABLE job_fixture (
  job_id            text NOT NULL,
  project_id        text NOT NULL REFERENCES project (project_id),
  state             text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'waiting_for_ai', 'done', 'failed')),
  prompt            text NOT NULL,
  attempts          integer NOT NULL DEFAULT 0,
  max_attempts      integer NOT NULL DEFAULT 3,
  last_error_code   text,
  lease_id          text,
  lease_worker_id   text,
  lease_expires_at  timestamptz,
  result            jsonb,
  model_name        text,
  model_digest      text,
  submitted_lease_id text,
  completed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, job_id),
  UNIQUE (job_id),
  CHECK ((state = 'running') = (lease_id IS NOT NULL))
);
CREATE INDEX job_fixture_claimable ON job_fixture (created_at) WHERE state IN ('queued', 'waiting_for_ai', 'running');
