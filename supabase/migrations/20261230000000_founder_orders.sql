create table public.founder_orders (
  id text primary key,
  payment text unique not null,
  offer text not null check (offer in ('call','sprint')),
  created_at timestamptz not null default now(),
  booking_url text,
  emailed_at timestamptz,
  refunded boolean not null default false,
  lease uuid,
  locked_until timestamptz not null default now()
);
alter table public.founder_orders enable row level security;
revoke all on public.founder_orders from public, anon, authenticated;
grant select, insert, update on public.founder_orders to service_role;
