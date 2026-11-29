CREATE SEQUENCE IF NOT EXISTS server_seq AS BIGINT START WITH 1;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'helper')),
  owner_id UUID NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'sw')),
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT NOT NULL DEFAULT nextval('server_seq')
);
CREATE INDEX IF NOT EXISTS users_owner_id_idx ON users(owner_id);

CREATE TABLE IF NOT EXISTS farms (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  location TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT NOT NULL DEFAULT nextval('server_seq'),
  UNIQUE (owner_id)
);

CREATE TABLE IF NOT EXISTS groups (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  species TEXT NOT NULL CHECK (species IN ('chicken', 'cow', 'other')),
  kind TEXT NOT NULL CHECK (kind IN ('layers', 'broilers', 'chicks', 'dairy_cow', 'calf', 'heifer', 'bull', 'other')),
  start_count INTEGER NOT NULL CHECK (start_count >= 0),
  start_date DATE NOT NULL,
  birth_or_hatch_date DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT NOT NULL DEFAULT nextval('server_seq')
);
CREATE INDEX IF NOT EXISTS groups_owner_seq_idx ON groups(owner_id, server_seq);

CREATE TABLE IF NOT EXISTS entries (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES users(id),
  group_id UUID REFERENCES groups(id),
  type TEXT NOT NULL CHECK (type IN ('eggs', 'milk', 'feed', 'money_in', 'money_out', 'added', 'died', 'sold', 'vaccine', 'treatment')),
  quantity NUMERIC(14, 3),
  unit TEXT,
  amount_kes NUMERIC(14, 2),
  date DATE NOT NULL,
  note TEXT,
  category TEXT,
  reason TEXT,
  feed_type TEXT,
  vaccine_name TEXT,
  next_due_date DATE,
  sold_to TEXT,
  source_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT NOT NULL DEFAULT nextval('server_seq')
);
CREATE INDEX IF NOT EXISTS entries_owner_seq_idx ON entries(owner_id, server_seq);
CREATE INDEX IF NOT EXISTS entries_owner_date_idx ON entries(owner_id, date);
CREATE UNIQUE INDEX IF NOT EXISTS entries_source_entry_id_unique ON entries(source_entry_id) WHERE source_entry_id IS NOT NULL;
