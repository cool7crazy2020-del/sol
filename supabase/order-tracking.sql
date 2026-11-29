-- SOL order tracking fields. Run once in the Supabase SQL Editor.
alter table public.sol_orders
  add column if not exists fulfillment_status text not null default 'processing',
  add column if not exists tracking_number text,
  add column if not exists tracking_carrier text,
  add column if not exists tracking_url text;

alter table public.sol_orders
  drop constraint if exists sol_orders_fulfillment_status_check;

alter table public.sol_orders
  add constraint sol_orders_fulfillment_status_check
  check (fulfillment_status in ('processing', 'in_production', 'shipped', 'delivered'));
