create table users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password_hash text not null,
  failed_logins integer not null default 0,
  locked_until bigint,
  created_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  token_hash text not null unique,
  user_agent text,
  created_at bigint not null,
  last_seen_at bigint not null,
  expires_at bigint not null
);

create index sessions_user_id_idx on sessions (user_id);

create sequence records_version_seq;

create table records (
  user_id uuid not null references users (id) on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at bigint not null,
  deleted_at bigint,
  version bigint not null default nextval('records_version_seq'),
  primary key (user_id, collection, id)
);

create index records_user_version_idx on records (user_id, version);
