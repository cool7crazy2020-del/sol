-- Link each paid SOL order to its matching Tapstitch supplier order.
-- Run once in the Supabase SQL Editor.
alter table public.sol_orders
  add column if not exists tapstitch_order_number text;

create unique index if not exists sol_orders_tapstitch_order_number_unique
  on public.sol_orders (tapstitch_order_number)
  where tapstitch_order_number is not null and btrim(tapstitch_order_number) <> '';
