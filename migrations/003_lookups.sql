create table lookups (
  key text primary key,
  result jsonb not null,
  model text not null,
  created_at bigint not null
);

create table lookup_usage (
  user_id uuid not null references users (id) on delete cascade,
  day text not null,
  model_calls integer not null,
  primary key (user_id, day)
);
