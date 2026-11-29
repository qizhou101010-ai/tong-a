create table projects (
  id uuid primary key,
  lane text not null check (lane in ('production', 'preview')),
  title text not null,
  brief text not null default '',
  status text not null default 'active' check (status in ('active', 'paused', 'done')),
  sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_lane_updated on projects (lane, updated_at desc);

create table seats (
  id uuid primary key,
  lane text not null check (lane in ('production', 'preview')),
  name text not null,
  role text not null default '',
  created_at timestamptz not null default now(),
  unique (lane, name)
);

create table messages (
  id uuid primary key,
  project_id uuid not null references projects (id) on delete cascade,
  seat_id uuid not null references seats (id),
  kind text not null check (kind in ('note', 'question', 'handoff', 'decision')),
  body text not null,
  actor_kind text not null check (actor_kind in ('person', 'key')),
  actor_label text not null,
  created_at timestamptz not null default now()
);

create index messages_project_created on messages (project_id, created_at);

create table tasks (
  id uuid primary key,
  project_id uuid not null references projects (id) on delete cascade,
  title text not null,
  detail text not null default '',
  status text not null default 'open' check (status in ('open', 'claimed', 'done')),
  seat_id uuid references seats (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tasks_project_created on tasks (project_id, created_at);

create table drafts (
  project_id uuid primary key references projects (id) on delete cascade,
  body text not null default '',
  seat_id uuid references seats (id),
  updated_at timestamptz not null default now()
);

create table draft_revisions (
  id uuid primary key,
  project_id uuid not null references projects (id) on delete cascade,
  seat_id uuid references seats (id),
  note text not null,
  body text not null,
  actor_kind text not null check (actor_kind in ('person', 'key')),
  actor_label text not null,
  created_at timestamptz not null default now()
);

create index draft_revisions_project_created on draft_revisions (project_id, created_at desc);

create table lane_ready (
  lane text primary key check (lane in ('production', 'preview'))
);
