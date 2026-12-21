-- Estrutura de dados da central ROBOCEP.
-- Execute primeiro este arquivo no editor SQL do Supabase.
BEGIN;
CREATE SCHEMA IF NOT EXISTS robocep;

CREATE TABLE IF NOT EXISTS robocep.resources (
  id text PRIMARY KEY,
  area text NOT NULL CHECK (area IN ('Material', 'Espaço', 'Equipamento', 'Serviços')),
  category text NOT NULL,
  group_name text,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS robocep.requests (
  id text PRIMARY KEY,
  resource_id text REFERENCES robocep.resources(id) ON DELETE SET NULL,
  resource_name text NOT NULL,
  area text NOT NULL,
  requester text NOT NULL,
  team text NOT NULL,
  email text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  purpose text NOT NULL,
  starts_at timestamp without time zone,
  ends_at timestamp without time zone,
  status text NOT NULL DEFAULT 'Pendente' CHECK (status IN ('Pendente', 'Aprovada', 'Recusada')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CHECK (ends_at IS NULL OR starts_at IS NOT NULL AND ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS requests_status_idx ON robocep.requests(status);
CREATE INDEX IF NOT EXISTS requests_resource_idx ON robocep.requests(resource_id);
COMMIT;
