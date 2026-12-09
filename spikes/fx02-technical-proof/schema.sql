-- THROWAWAY PROOF SCHEMA (FX-02). Not the Flux data model.
-- The real schema and migrations are FX-04, built from design pack section 5 once the pack is approved.
-- Re-runnable: drops and recreates the proof tables in the schema named by FLUX_DB_SCHEMA (default flux_proof).

DROP SCHEMA IF EXISTS :"schema" CASCADE;
CREATE SCHEMA :"schema";
SET search_path TO :"schema";

CREATE TABLE project (
  project_id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name         text NOT NULL,
  members      text[] NOT NULL DEFAULT '{}',   -- display names used for owner matching (proof shortcut)
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE membership (
  project_id   uuid NOT NULL REFERENCES project(project_id) ON DELETE CASCADE,
  user_oid     text NOT NULL,                  -- Entra object ID from the token's oid claim
  role         text NOT NULL CHECK (role IN ('Admin', 'Reviewer', 'Contributor', 'Reader')),
  granted_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_oid)
);

CREATE TABLE processing_job (
  job_id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id       uuid NOT NULL REFERENCES project(project_id) ON DELETE CASCADE,
  type             text NOT NULL DEFAULT 'draft' CHECK (type IN ('draft')),
  title            text NOT NULL,
  state            text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'waiting_for_ai', 'failed', 'done')),
  attempts         integer NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  leased_by        text,
  last_error_code  text,
  contract_version text NOT NULL DEFAULT 'flux.james.draft/1',
  input            jsonb NOT NULL,             -- { transcriptVersionId, meetingDate, segments[] }
  model            jsonb,
  dropped_count    integer,
  created_by       text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX processing_job_claim ON processing_job (state, next_attempt_at);

CREATE TABLE proposal (
  proposal_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id       uuid NOT NULL REFERENCES processing_job(job_id) ON DELETE CASCADE,
  project_id   uuid NOT NULL REFERENCES project(project_id) ON DELETE CASCADE,
  fields       jsonb NOT NULL,
  evidence     jsonb NOT NULL,
  flags        text[] NOT NULL DEFAULT '{}',
  confidence   text NOT NULL,
  state        text NOT NULL DEFAULT 'draft' CHECK (state = 'draft'),  -- the proof never approves or publishes
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_event (
  audit_id       bigserial PRIMARY KEY,
  project_id     uuid,
  actor_oid      text,
  action         text NOT NULL,
  target_type    text,
  target_id      text,
  outcome        text NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  at             timestamptz NOT NULL DEFAULT now(),
  correlation_id text NOT NULL
);
