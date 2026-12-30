-- ============================================================================
-- ALMAS Order Portal — Phase 1: PostgreSQL Schema, RLS & Atomic Stock RPCs
-- Target: Supabase Free Tier (PostgreSQL 15+)
-- Safe to run multiple times (idempotent where possible).
-- Existing Google Sheets / Apps Script app is NOT touched.
-- ============================================================================

-- Uses only built-in PostgreSQL functions (no extra extensions needed).

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  company_name text not null default 'ALMAS',
  currency text not null default 'AED',
  low_stock_threshold numeric(14,2) not null default 15 check (low_stock_threshold >= 1),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  name text not null,
  role text not null check (role in ('admin', 'salesperson')),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  email text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id text primary key,
  category text not null default 'GENERAL',
  name text not null,
  unit text not null default 'PCS',
  price numeric(14,2) not null default 0 check (price >= 0),
  stock numeric(14,2) not null default 0 check (stock >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  updated_at timestamptz not null default now()
);

create table if not exists public.shops (
  id text primary key,
  name text not null,
  area text not null default '',
  phone text not null default '',
  added_by text not null default 'Salesperson',
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  order_id text primary key,
  date_time timestamptz not null default now(),
  salesperson_id text not null,
  salesperson_auth_id uuid references public.profiles(id) on delete set null,
  salesperson_name text not null,
  shop_name text not null,
  grand_total numeric(14,2) not null default 0 check (grand_total >= 0),
  status text not null default 'CONFIRMED' check (status in ('CONFIRMED', 'CANCELLED')),
  notes text not null default '',
  edited_at timestamptz
);

create table if not exists public.order_items (
  id bigserial primary key,
  order_id text not null references public.orders(order_id) on delete cascade,
  product_id text not null,
  name text not null,
  unit text not null default 'PCS',
  qty numeric(14,2) not null check (qty > 0),
  price numeric(14,2) not null check (price >= 0),
  item_total numeric(14,2) not null check (item_total >= 0)
);

create table if not exists public.stock_transactions (
  tx_id text primary key,
  date_time timestamptz not null default now(),
  product_id text not null,
  product_name text not null,
  type text not null check (
    type in (
      'ORDER_DEDUCT',
      'ORDER_EDIT',
      'ORDER_CANCEL_RESTORE',
      'RESTOCK',
      'ADJUSTMENT',
      'INITIAL_STOCK',
      'ADMIN_EDIT'
    )
  ),
  qty_change numeric(14,2) not null,
  stock_after numeric(14,2) not null check (stock_after >= 0),
  ref_id text not null default '',
  actor text not null default 'Administrator',
  note text not null default ''
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES (Fast mobile & admin scrolling at scale)
-- ----------------------------------------------------------------------------

create index if not exists idx_products_status_category on public.products (status, category);
create index if not exists idx_products_name_lower on public.products (lower(name));
create unique index if not exists idx_shops_name_lower_unique on public.shops (lower(name));
create index if not exists idx_orders_date_desc on public.orders (date_time desc);
create index if not exists idx_orders_sp_auth_date on public.orders (salesperson_auth_id, date_time desc);
create index if not exists idx_orders_status_date on public.orders (status, date_time desc);
create index if not exists idx_order_items_order_id on public.order_items (order_id);
create index if not exists idx_stock_tx_date_desc on public.stock_transactions (date_time desc);
create index if not exists idx_stock_tx_product_date on public.stock_transactions (product_id, date_time desc);

-- ----------------------------------------------------------------------------
-- 3. INTERNAL HELPERS & ROLE CHECKS
-- ----------------------------------------------------------------------------

create or replace function public.gen_almas_id(p_prefix text)
returns text
language sql
volatile
set search_path = public
as $$
  select p_prefix || '-' || to_char(now() at time zone 'UTC', 'YYMMDDHH24MISS') || '-' ||
         lpad(((floor(random() * 900)::int) + 100)::text, 3, '0') ||
         substr(replace(gen_random_uuid()::text, '-', ''), 1, 2);
$$;

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.status = 'Active'
  );
$$;

create or replace function public.is_active_salesperson()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'salesperson'
      and p.status = 'Active'
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.status = 'Active'
  );
$$;

-- Safe public login picker list (NO PINs/passwords, NO admin email, NO inventory/orders)
drop function if exists public.get_login_options();
create or replace function public.get_login_options()
returns table (code text, name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select p.code, p.name, p.email
  from public.profiles p
  where p.role = 'salesperson'
    and p.status = 'Active'
  order by p.code asc;
$$;

-- Safe public branding for sign-in screen
create or replace function public.get_public_branding()
returns table (company_name text, currency text)
language sql
stable
security definer
set search_path = public
as $$
  select s.company_name, s.currency
  from public.app_settings s
  where s.id = 1;
$$;

-- Auto-update updated_at timestamps
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_products_touch on public.products;
create trigger trg_products_touch
  before update on public.products
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_settings_touch on public.app_settings;
create trigger trg_settings_touch
  before update on public.app_settings
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

alter table public.app_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.shops enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.stock_transactions enable row level security;

-- app_settings
drop policy if exists "settings_read_active" on public.app_settings;
create policy "settings_read_active" on public.app_settings
  for select to authenticated
  using (public.is_active_user());

drop policy if exists "settings_update_admin" on public.app_settings;
create policy "settings_update_admin" on public.app_settings
  for update to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

-- profiles
drop policy if exists "profiles_read_own_or_admin" on public.profiles;
create policy "profiles_read_own_or_admin" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_active_admin());

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
  for update to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

drop policy if exists "profiles_admin_insert" on public.profiles;
create policy "profiles_admin_insert" on public.profiles
  for insert to authenticated
  with check (public.is_active_admin());

drop policy if exists "profiles_admin_delete" on public.profiles;
create policy "profiles_admin_delete" on public.profiles
  for delete to authenticated
  using (public.is_active_admin());

-- products
drop policy if exists "products_read_role_scoped" on public.products;
create policy "products_read_role_scoped" on public.products
  for select to authenticated
  using (
    public.is_active_admin()
    or (public.is_active_salesperson() and status = 'Active')
  );

drop policy if exists "products_admin_write" on public.products;
create policy "products_admin_write" on public.products
  for all to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

-- shops
drop policy if exists "shops_read_active" on public.shops;
create policy "shops_read_active" on public.shops
  for select to authenticated
  using (public.is_active_user());

drop policy if exists "shops_insert_active" on public.shops;
create policy "shops_insert_active" on public.shops
  for insert to authenticated
  with check (public.is_active_user());

drop policy if exists "shops_update_admin" on public.shops;
create policy "shops_update_admin" on public.shops
  for update to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

drop policy if exists "shops_delete_admin" on public.shops;
create policy "shops_delete_admin" on public.shops
  for delete to authenticated
  using (public.is_active_admin());

-- orders (mutations go ONLY through atomic RPCs)
drop policy if exists "orders_read_own_or_admin" on public.orders;
create policy "orders_read_own_or_admin" on public.orders
  for select to authenticated
  using (
    public.is_active_admin()
    or (public.is_active_salesperson() and salesperson_auth_id = auth.uid())
  );

-- order_items (mutations go ONLY through atomic RPCs)
drop policy if exists "order_items_read_via_order" on public.order_items;
create policy "order_items_read_via_order" on public.order_items
  for select to authenticated
  using (
    public.is_active_admin()
    or exists (
      select 1
      from public.orders o
      where o.order_id = order_items.order_id
        and o.salesperson_auth_id = auth.uid()
        and public.is_active_salesperson()
    )
  );

-- stock_transactions (admin read-only; writes ONLY via atomic RPCs)
drop policy if exists "stock_tx_read_admin" on public.stock_transactions;
create policy "stock_tx_read_admin" on public.stock_transactions
  for select to authenticated
  using (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 5. ATOMIC BUSINESS LOGIC RPC FUNCTIONS
--    First-Confirmed, First-Served stock protection with ordered row locks.
-- ----------------------------------------------------------------------------

-- 5a. Submit Order (Salesperson or Admin)
create or replace function public.submit_order(
  p_shop_name text,
  p_items jsonb,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_clean_shop text;
  v_clean_notes text;
  v_order_id text;
  v_now timestamptz := now();
  v_grand_total numeric(14,2) := 0;
  v_issues jsonb := '[]'::jsonb;
  v_req record;
  v_prod public.products%rowtype;
  v_qty numeric(14,2);
  v_unit_price numeric(14,2);
  v_item_total numeric(14,2);
  v_next_stock numeric(14,2);
  v_order_items_json jsonb := '[]'::jsonb;
  v_has_valid boolean := false;
begin
  -- Verify authenticated active user
  select * into v_profile
  from public.profiles
  where id = auth.uid() and status = 'Active';

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Your account is disabled or not signed in.'
    );
  end if;

  v_clean_shop := btrim(coalesce(p_shop_name, ''));
  v_clean_notes := btrim(coalesce(p_notes, ''));

  if v_clean_shop = '' then
    return jsonb_build_object(
      'success', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Shop name is required.'
    );
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object(
      'success', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Add at least one product.'
    );
  end if;

  -- Merge duplicate product rows and lock products in deterministic order (prevents deadlocks)
  for v_req in
    select
      btrim(item->>'productId') as product_id,
      round(sum(greatest(coalesce((item->>'qty')::numeric, 0), 0)), 2) as qty,
      (array_agg(item->>'price' order by ord desc) filter (where item->>'price' is not null and btrim(item->>'price') <> ''))[1] as raw_price
    from jsonb_array_elements(p_items) with ordinality as t(item, ord)
    where coalesce((item->>'qty')::numeric, 0) > 0
      and coalesce(btrim(item->>'productId'), '') <> ''
    group by btrim(item->>'productId')
    order by btrim(item->>'productId') asc
  loop
    v_has_valid := true;
    v_qty := v_req.qty;

    select * into v_prod
    from public.products
    where id = v_req.product_id
    for update;

    if not found then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'productId', v_req.product_id,
        'name', 'Product ' || v_req.product_id,
        'available', 0,
        'requested', v_qty,
        'message', 'Product ' || v_req.product_id || ' not found.'
      ));
      continue;
    end if;

    if v_prod.status <> 'Active' then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'productId', v_prod.id,
        'name', v_prod.name,
        'available', 0,
        'requested', v_qty,
        'message', v_prod.name || ' is inactive.'
      ));
      continue;
    end if;

    if v_qty > v_prod.stock then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'productId', v_prod.id,
        'name', v_prod.name,
        'available', v_prod.stock,
        'requested', v_qty,
        'message', case
          when v_prod.stock <= 0 then v_prod.name || ' is OUT OF STOCK.'
          else 'Insufficient Stock for ' || v_prod.name || ' – Only ' || v_prod.stock || ' Available.'
        end
      ));
      continue;
    end if;
  end loop;

  if not v_has_valid then
    return jsonb_build_object(
      'success', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Add at least one product.'
    );
  end if;

  if jsonb_array_length(v_issues) > 0 then
    return jsonb_build_object(
      'success', false,
      'code', 'INSUFFICIENT_STOCK',
      'issues', v_issues,
      'message', (
        select string_agg(el->>'message', ' | ')
        from jsonb_array_elements(v_issues) as el
      )
    );
  end if;

  -- All items verified and locked: create order header first
  v_order_id := public.gen_almas_id('ORD');

  insert into public.orders (
    order_id, date_time, salesperson_id, salesperson_auth_id,
    salesperson_name, shop_name, grand_total, status, notes
  ) values (
    v_order_id, v_now, v_profile.code, v_profile.id,
    v_profile.name, v_clean_shop, 0, 'CONFIRMED', v_clean_notes
  );

  -- Deduct stock, insert order items & ledger entries
  for v_req in
    select
      btrim(item->>'productId') as product_id,
      round(sum(greatest(coalesce((item->>'qty')::numeric, 0), 0)), 2) as qty,
      (array_agg(item->>'price' order by ord desc) filter (where item->>'price' is not null and btrim(item->>'price') <> ''))[1] as raw_price
    from jsonb_array_elements(p_items) with ordinality as t(item, ord)
    where coalesce((item->>'qty')::numeric, 0) > 0
      and coalesce(btrim(item->>'productId'), '') <> ''
    group by btrim(item->>'productId')
    order by btrim(item->>'productId') asc
  loop
    select * into v_prod from public.products where id = v_req.product_id for update;

    v_qty := v_req.qty;
    v_unit_price := case
      when v_req.raw_price is not null and btrim(v_req.raw_price) ~ '^[0-9]+(\.[0-9]+)?$'
        then round(btrim(v_req.raw_price)::numeric, 2)
      else v_prod.price
    end;
    v_item_total := round(v_qty * v_unit_price, 2);
    v_grand_total := round(v_grand_total + v_item_total, 2);
    v_next_stock := greatest(0, round(v_prod.stock - v_qty, 2));

    update public.products
    set stock = v_next_stock
    where id = v_prod.id;

    insert into public.order_items (
      order_id, product_id, name, unit, qty, price, item_total
    ) values (
      v_order_id, v_prod.id, v_prod.name, v_prod.unit, v_qty, v_unit_price, v_item_total
    );

    insert into public.stock_transactions (
      tx_id, date_time, product_id, product_name, type,
      qty_change, stock_after, ref_id, actor, note
    ) values (
      public.gen_almas_id('TX'), v_now, v_prod.id, v_prod.name, 'ORDER_DEDUCT',
      -v_qty, v_next_stock, v_order_id, v_profile.name, 'Shop: ' || v_clean_shop
    );

    v_order_items_json := v_order_items_json || jsonb_build_array(jsonb_build_object(
      'productId', v_prod.id,
      'name', v_prod.name,
      'unit', v_prod.unit,
      'qty', v_qty,
      'price', v_unit_price,
      'itemTotal', v_item_total
    ));
  end loop;

  update public.orders
  set grand_total = v_grand_total
  where order_id = v_order_id;

  return jsonb_build_object(
    'success', true,
    'order', jsonb_build_object(
      'orderId', v_order_id,
      'dateTime', v_now,
      'salespersonId', v_profile.code,
      'salespersonName', v_profile.name,
      'shopName', v_clean_shop,
      'grandTotal', v_grand_total,
      'status', 'CONFIRMED',
      'notes', v_clean_notes,
      'items', v_order_items_json
    )
  );
end;
$$;

-- 5b. Admin Edit Order (automatic stock delta reconciliation)
create or replace function public.admin_edit_order(
  p_order_id text,
  p_shop_name text,
  p_notes text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_order public.orders%rowtype;
  v_clean_shop text;
  v_now timestamptz := now();
  v_rec record;
  v_prod public.products%rowtype;
  v_old_item public.order_items%rowtype;
  v_extra numeric(14,2);
  v_delta numeric(14,2);
  v_next_stock numeric(14,2);
  v_unit_price numeric(14,2);
  v_name text;
  v_unit text;
  v_item_total numeric(14,2);
  v_grand_total numeric(14,2) := 0;
  v_issues text[] := '{}';
  v_has_valid boolean := false;
begin
  if not public.is_active_admin() then
    return jsonb_build_object('success', false, 'message', 'Admin access required.');
  end if;

  select name into v_admin_name from public.profiles where id = auth.uid();

  select * into v_order from public.orders where order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('success', false, 'message', 'Order not found.');
  end if;
  if v_order.status = 'CANCELLED' then
    return jsonb_build_object('success', false, 'message', 'Cannot edit a cancelled order.');
  end if;

  v_clean_shop := btrim(coalesce(p_shop_name, ''));
  if v_clean_shop = '' then
    return jsonb_build_object('success', false, 'message', 'Shop name is required.');
  end if;

  -- Check extra stock required across union of old and new products
  for v_rec in
    with old_q as (
      select product_id, round(sum(qty), 2) as qty
      from public.order_items
      where order_id = p_order_id
      group by product_id
    ),
    new_q as (
      select
        btrim(item->>'productId') as product_id,
        round(sum(greatest(coalesce((item->>'qty')::numeric, 0), 0)), 2) as qty,
        (array_agg(item->>'price' order by ord desc) filter (where item->>'price' is not null and btrim(item->>'price') <> ''))[1] as raw_price
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as t(item, ord)
      where coalesce((item->>'qty')::numeric, 0) > 0
        and coalesce(btrim(item->>'productId'), '') <> ''
      group by btrim(item->>'productId')
    )
    select
      coalesce(o.product_id, n.product_id) as product_id,
      coalesce(o.qty, 0) as old_qty,
      coalesce(n.qty, 0) as new_qty,
      n.raw_price
    from old_q o
    full outer join new_q n on o.product_id = n.product_id
    order by coalesce(o.product_id, n.product_id) asc
  loop
    if v_rec.new_qty > 0 then v_has_valid := true; end if;
    v_extra := round(v_rec.new_qty - v_rec.old_qty, 2);
    if v_extra > 0 then
      select * into v_prod from public.products where id = v_rec.product_id for update;
      if not found then
        v_issues := array_append(v_issues, 'Product ' || v_rec.product_id || ' not found.');
      elsif v_extra > v_prod.stock then
        v_issues := array_append(
          v_issues,
          'Insufficient stock for ' || v_prod.name || ': need ' || v_extra || ' more, only ' || v_prod.stock || ' available.'
        );
      end if;
    end if;
  end loop;

  if not v_has_valid then
    return jsonb_build_object(
      'success', false,
      'message', 'Order must contain at least one item. Cancel the order instead.'
    );
  end if;

  if array_length(v_issues, 1) > 0 then
    return jsonb_build_object('success', false, 'message', array_to_string(v_issues, ' | '));
  end if;

  -- Cache old items into a temp map via CTE and apply stock deltas
  for v_rec in
    with old_q as (
      select product_id, round(sum(qty), 2) as qty, max(price) as old_price, max(name) as old_name, max(unit) as old_unit
      from public.order_items
      where order_id = p_order_id
      group by product_id
    ),
    new_q as (
      select
        btrim(item->>'productId') as product_id,
        round(sum(greatest(coalesce((item->>'qty')::numeric, 0), 0)), 2) as qty,
        (array_agg(item->>'price' order by ord desc) filter (where item->>'price' is not null and btrim(item->>'price') <> ''))[1] as raw_price
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as t(item, ord)
      where coalesce((item->>'qty')::numeric, 0) > 0
        and coalesce(btrim(item->>'productId'), '') <> ''
      group by btrim(item->>'productId')
    )
    select
      coalesce(o.product_id, n.product_id) as product_id,
      coalesce(o.qty, 0) as old_qty,
      coalesce(n.qty, 0) as new_qty,
      o.old_price,
      o.old_name,
      o.old_unit,
      n.raw_price
    from old_q o
    full outer join new_q n on o.product_id = n.product_id
    order by coalesce(o.product_id, n.product_id) asc
  loop
    v_delta := round(v_rec.old_qty - v_rec.new_qty, 2);
    if v_delta <> 0 then
      select * into v_prod from public.products where id = v_rec.product_id for update;
      if found then
        v_next_stock := greatest(0, round(v_prod.stock + v_delta, 2));
        update public.products set stock = v_next_stock where id = v_prod.id;

        insert into public.stock_transactions (
          tx_id, date_time, product_id, product_name, type,
          qty_change, stock_after, ref_id, actor, note
        ) values (
          public.gen_almas_id('TX'), v_now, v_prod.id, v_prod.name, 'ORDER_EDIT',
          v_delta, v_next_stock, p_order_id, coalesce(v_admin_name, 'Administrator'),
          'Order edited (' || v_rec.old_qty || ' -> ' || v_rec.new_qty || ')'
        );
      end if;
    end if;
  end loop;

  -- Rebuild order items using old metadata before deleting old rows
  create temp table if not exists _tmp_old_order_items (
    product_id text primary key,
    name text,
    unit text,
    price numeric(14,2)
  ) on commit drop;
  truncate _tmp_old_order_items;

  insert into _tmp_old_order_items (product_id, name, unit, price)
  select product_id, max(name), max(unit), max(price)
  from public.order_items
  where order_id = p_order_id
  group by product_id;

  delete from public.order_items where order_id = p_order_id;

  for v_rec in
    select
      btrim(item->>'productId') as product_id,
      round(sum(greatest(coalesce((item->>'qty')::numeric, 0), 0)), 2) as qty,
      (array_agg(item->>'price' order by ord desc) filter (where item->>'price' is not null and btrim(item->>'price') <> ''))[1] as raw_price
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as t(item, ord)
    where coalesce((item->>'qty')::numeric, 0) > 0
      and coalesce(btrim(item->>'productId'), '') <> ''
    group by btrim(item->>'productId')
    order by btrim(item->>'productId') asc
  loop
    select * into v_prod from public.products where id = v_rec.product_id;
    select * into v_old_item from (
      select null::bigint as id, p_order_id as order_id, t.product_id, t.name, t.unit, 0::numeric as qty, t.price, 0::numeric as item_total
      from _tmp_old_order_items t where t.product_id = v_rec.product_id
    ) s;

    v_unit_price := case
      when v_rec.raw_price is not null and btrim(v_rec.raw_price) ~ '^[0-9]+(\.[0-9]+)?$' then round(btrim(v_rec.raw_price)::numeric, 2)
      when v_old_item.price is not null then v_old_item.price
      when v_prod.id is not null then v_prod.price
      else 0
    end;
    v_name := coalesce(v_old_item.name, v_prod.name, v_rec.product_id);
    v_unit := coalesce(v_old_item.unit, v_prod.unit, 'PCS');
    v_item_total := round(v_rec.qty * v_unit_price, 2);
    v_grand_total := round(v_grand_total + v_item_total, 2);

    insert into public.order_items (
      order_id, product_id, name, unit, qty, price, item_total
    ) values (
      p_order_id, v_rec.product_id, v_name, v_unit, v_rec.qty, v_unit_price, v_item_total
    );
  end loop;

  update public.orders
  set shop_name = v_clean_shop,
      notes = btrim(coalesce(p_notes, '')),
      grand_total = v_grand_total,
      edited_at = v_now
  where order_id = p_order_id;

  return jsonb_build_object('success', true);
end;
$$;

-- 5c. Admin Cancel Order (automatic full stock restoration)
create or replace function public.admin_cancel_order(
  p_order_id text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_order public.orders%rowtype;
  v_item record;
  v_prod public.products%rowtype;
  v_next_stock numeric(14,2);
  v_now timestamptz := now();
  v_note text;
begin
  if not public.is_active_admin() then
    return jsonb_build_object('success', false, 'message', 'Admin access required.');
  end if;

  select name into v_admin_name from public.profiles where id = auth.uid();
  select * into v_order from public.orders where order_id = p_order_id for update;

  if not found then
    return jsonb_build_object('success', false, 'message', 'Order not found.');
  end if;
  if v_order.status = 'CANCELLED' then
    return jsonb_build_object('success', false, 'message', 'Order is already cancelled.');
  end if;

  v_note := nullif(btrim(coalesce(p_reason, '')), '');

  for v_item in
    select product_id, round(sum(qty), 2) as qty
    from public.order_items
    where order_id = p_order_id
    group by product_id
    order by product_id asc
  loop
    select * into v_prod from public.products where id = v_item.product_id for update;
    if found then
      v_next_stock := round(v_prod.stock + v_item.qty, 2);
      update public.products set stock = v_next_stock where id = v_prod.id;

      insert into public.stock_transactions (
        tx_id, date_time, product_id, product_name, type,
        qty_change, stock_after, ref_id, actor, note
      ) values (
        public.gen_almas_id('TX'), v_now, v_prod.id, v_prod.name, 'ORDER_CANCEL_RESTORE',
        v_item.qty, v_next_stock, p_order_id, coalesce(v_admin_name, 'Administrator'),
        coalesce(v_note, 'Order cancelled by Admin')
      );
    end if;
  end loop;

  update public.orders
  set status = 'CANCELLED',
      notes = coalesce(v_note, notes),
      edited_at = v_now
  where order_id = p_order_id;

  return jsonb_build_object('success', true);
end;
$$;

-- 5d. Admin Save Product (create or update + stock audit log)
create or replace function public.admin_save_product(
  p_id text,
  p_category text,
  p_name text,
  p_unit text,
  p_price numeric,
  p_stock numeric,
  p_status text default 'Active'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_cat text := upper(coalesce(nullif(btrim(p_category), ''), 'GENERAL'));
  v_unit text := upper(coalesce(nullif(btrim(p_unit), ''), 'PCS'));
  v_price numeric(14,2) := greatest(0, round(coalesce(p_price, 0), 2));
  v_stock numeric(14,2) := round(coalesce(p_stock, 0), 2);
  v_status text := case when p_status = 'Inactive' then 'Inactive' else 'Active' end;
  v_existing public.products%rowtype;
  v_delta numeric(14,2);
  v_new_id text;
  v_max_id bigint;
  v_now timestamptz := now();
begin
  if not public.is_active_admin() then
    return jsonb_build_object('success', false, 'message', 'Admin access required.');
  end if;
  if v_clean_name = '' then
    return jsonb_build_object('success', false, 'message', 'Product name is required.');
  end if;
  if v_stock < 0 then
    return jsonb_build_object('success', false, 'message', 'Stock cannot be negative.');
  end if;

  select name into v_admin_name from public.profiles where id = auth.uid();

  if coalesce(btrim(p_id), '') <> '' then
    select * into v_existing from public.products where id = btrim(p_id) for update;
    if not found then
      return jsonb_build_object('success', false, 'message', 'Product not found.');
    end if;

    v_delta := round(v_stock - v_existing.stock, 2);
    update public.products
    set category = v_cat,
        name = v_clean_name,
        unit = v_unit,
        price = v_price,
        stock = v_stock,
        status = v_status
    where id = v_existing.id;

    if v_delta <> 0 then
      insert into public.stock_transactions (
        tx_id, date_time, product_id, product_name, type,
        qty_change, stock_after, ref_id, actor, note
      ) values (
        public.gen_almas_id('TX'), v_now, v_existing.id, v_clean_name, 'ADMIN_EDIT',
        v_delta, v_stock, 'ADMIN_EDIT', coalesce(v_admin_name, 'Administrator'),
        'Product edit stock update'
      );
    end if;

    return jsonb_build_object('success', true, 'id', v_existing.id);
  end if;

  select coalesce(max(case when id ~ '^[0-9]+$' then id::bigint else 1000 end), 1000)
    into v_max_id
  from public.products;
  v_new_id := (v_max_id + 1)::text;

  insert into public.products (id, category, name, unit, price, stock, status)
  values (v_new_id, v_cat, v_clean_name, v_unit, v_price, v_stock, v_status);

  if v_stock > 0 then
    insert into public.stock_transactions (
      tx_id, date_time, product_id, product_name, type,
      qty_change, stock_after, ref_id, actor, note
    ) values (
      public.gen_almas_id('TX'), v_now, v_new_id, v_clean_name, 'INITIAL_STOCK',
      v_stock, v_stock, 'NEW_PRODUCT', coalesce(v_admin_name, 'Administrator'),
      'Initial stock on product creation'
    );
  end if;

  return jsonb_build_object('success', true, 'id', v_new_id);
end;
$$;

-- 5e. Admin Manual Stock Adjustment / Restock
create or replace function public.admin_adjust_stock(
  p_product_id text,
  p_delta numeric,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_prod public.products%rowtype;
  v_delta numeric(14,2) := round(coalesce(p_delta, 0), 2);
  v_next_stock numeric(14,2);
begin
  if not public.is_active_admin() then
    return jsonb_build_object('success', false, 'message', 'Admin access required.');
  end if;
  if v_delta = 0 then
    return jsonb_build_object('success', false, 'message', 'Adjustment quantity cannot be zero.');
  end if;

  select name into v_admin_name from public.profiles where id = auth.uid();
  select * into v_prod from public.products where id = p_product_id for update;
  if not found then
    return jsonb_build_object('success', false, 'message', 'Product not found.');
  end if;

  v_next_stock := round(v_prod.stock + v_delta, 2);
  if v_next_stock < 0 then
    return jsonb_build_object(
      'success', false,
      'message', 'Insufficient stock. Current available stock is ' || v_prod.stock || '.'
    );
  end if;

  update public.products set stock = v_next_stock where id = v_prod.id;

  insert into public.stock_transactions (
    tx_id, date_time, product_id, product_name, type,
    qty_change, stock_after, ref_id, actor, note
  ) values (
    public.gen_almas_id('TX'), now(), v_prod.id, v_prod.name,
    case when v_delta > 0 then 'RESTOCK' else 'ADJUSTMENT' end,
    v_delta, v_next_stock, 'ADMIN_ADJ', coalesce(v_admin_name, 'Administrator'),
    coalesce(nullif(btrim(p_note), ''), case when v_delta > 0 then 'Stock replenishment' else 'Manual stock reduction' end)
  );

  return jsonb_build_object('success', true, 'stock', v_next_stock);
end;
$$;

-- 5f. Admin Excel Import (merge or replace)
create or replace function public.admin_import_products(
  p_rows jsonb,
  p_mode text default 'merge'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_row jsonb;
  v_name text;
  v_id text;
  v_cat text;
  v_unit text;
  v_price numeric(14,2);
  v_stock numeric(14,2);
  v_status text;
  v_existing public.products%rowtype;
  v_seq bigint := 1001;
  v_count int := 0;
  v_delta numeric(14,2);
  v_now timestamptz := now();
begin
  if not public.is_active_admin() then
    return jsonb_build_object('success', false, 'message', 'Admin access required.');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('success', false, 'message', 'No product rows provided.');
  end if;

  select name into v_admin_name from public.profiles where id = auth.uid();

  if p_mode = 'replace' then
    delete from public.products;
    for v_row in select * from jsonb_array_elements(p_rows)
    loop
      v_name := btrim(coalesce(v_row->>'name', ''));
      if v_name = '' then continue; end if;

      v_id := case
        when coalesce(v_row->>'id', '') ~ '^[0-9]+$' then btrim(v_row->>'id')
        else v_seq::text
      end;
      if coalesce(v_row->>'id', '') !~ '^[0-9]+$' then v_seq := v_seq + 1; end if;

      v_cat := upper(coalesce(nullif(btrim(v_row->>'category'), ''), 'GENERAL'));
      v_unit := upper(coalesce(nullif(btrim(v_row->>'unit'), ''), 'PCS'));
      v_price := greatest(0, round(coalesce((v_row->>'price')::numeric, 0), 2));
      v_stock := greatest(0, round(coalesce((v_row->>'stock')::numeric, 0), 2));
      v_status := case when lower(coalesce(v_row->>'status', 'Active')) = 'inactive' then 'Inactive' else 'Active' end;

      insert into public.products (id, category, name, unit, price, stock, status)
      values (v_id, v_cat, v_name, v_unit, v_price, v_stock, v_status)
      on conflict (id) do update set
        category = excluded.category,
        name = excluded.name,
        unit = excluded.unit,
        price = excluded.price,
        stock = excluded.stock,
        status = excluded.status;

      if v_stock > 0 then
        insert into public.stock_transactions (
          tx_id, date_time, product_id, product_name, type,
          qty_change, stock_after, ref_id, actor, note
        ) values (
          public.gen_almas_id('TX'), v_now, v_id, v_name, 'INITIAL_STOCK',
          v_stock, v_stock, 'XLSX_IMPORT', coalesce(v_admin_name, 'Administrator'),
          'Catalog replaced via Excel import'
        );
      end if;

      v_count := v_count + 1;
    end loop;

    return jsonb_build_object('success', true, 'importedCount', v_count);
  end if;

  -- Merge mode
  select coalesce(max(case when id ~ '^[0-9]+$' then id::bigint else 1000 end), 1000)
    into v_seq
  from public.products;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_name := btrim(coalesce(v_row->>'name', ''));
    if v_name = '' then continue; end if;

    v_id := nullif(btrim(coalesce(v_row->>'id', '')), '');
    v_cat := upper(coalesce(nullif(btrim(v_row->>'category'), ''), 'GENERAL'));
    v_unit := upper(coalesce(nullif(btrim(v_row->>'unit'), ''), 'PCS'));
    v_price := greatest(0, round(coalesce((v_row->>'price')::numeric, 0), 2));
    v_stock := greatest(0, round(coalesce((v_row->>'stock')::numeric, 0), 2));
    v_status := case when lower(coalesce(v_row->>'status', 'Active')) = 'inactive' then 'Inactive' else 'Active' end;

    select * into v_existing
    from public.products
    where (v_id is not null and id = v_id) or lower(name) = lower(v_name)
    order by case when v_id is not null and id = v_id then 0 else 1 end
    limit 1
    for update;

    if found then
      v_delta := round(v_stock - v_existing.stock, 2);
      update public.products
      set category = v_cat,
          name = v_name,
          unit = v_unit,
          price = v_price,
          stock = v_stock,
          status = v_status
      where id = v_existing.id;

      if v_delta <> 0 then
        insert into public.stock_transactions (
          tx_id, date_time, product_id, product_name, type,
          qty_change, stock_after, ref_id, actor, note
        ) values (
          public.gen_almas_id('TX'), v_now, v_existing.id, v_name, 'ADMIN_EDIT',
          v_delta, v_stock, 'XLSX_MERGE', coalesce(v_admin_name, 'Administrator'),
          'Updated via Excel import'
        );
      end if;
    else
      if v_id is null then
        v_seq := v_seq + 1;
        v_id := v_seq::text;
      end if;

      insert into public.products (id, category, name, unit, price, stock, status)
      values (v_id, v_cat, v_name, v_unit, v_price, v_stock, v_status);

      if v_stock > 0 then
        insert into public.stock_transactions (
          tx_id, date_time, product_id, product_name, type,
          qty_change, stock_after, ref_id, actor, note
        ) values (
          public.gen_almas_id('TX'), v_now, v_id, v_name, 'INITIAL_STOCK',
          v_stock, v_stock, 'XLSX_IMPORT', coalesce(v_admin_name, 'Administrator'),
          'Added via Excel import'
        );
      end if;
    end if;

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'importedCount', v_count);
end;
$$;

-- 5g. Save Shop (duplicate-safe add or admin edit)
create or replace function public.save_shop_record(
  p_id text,
  p_name text,
  p_area text default '',
  p_phone text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_area text := btrim(coalesce(p_area, ''));
  v_clean_phone text := btrim(coalesce(p_phone, ''));
  v_dup public.shops%rowtype;
  v_max_num bigint;
  v_new_id text;
  v_shop public.shops%rowtype;
begin
  select * into v_profile from public.profiles where id = auth.uid() and status = 'Active';
  if not found then
    return jsonb_build_object('success', false, 'message', 'Sign in required.');
  end if;
  if v_clean_name = '' then
    return jsonb_build_object('success', false, 'message', 'Shop name is required.');
  end if;

  select * into v_dup
  from public.shops
  where lower(name) = lower(v_clean_name)
    and id <> coalesce(nullif(btrim(p_id), ''), '__NONE__')
  limit 1;

  if found then
    return jsonb_build_object(
      'success', false,
      'message', '"' || v_dup.name || '" is already saved.',
      'shop', jsonb_build_object(
        'id', v_dup.id, 'name', v_dup.name, 'area', v_dup.area,
        'phone', v_dup.phone, 'addedBy', v_dup.added_by, 'createdAt', v_dup.created_at
      )
    );
  end if;

  if coalesce(btrim(p_id), '') <> '' then
    if v_profile.role <> 'admin' then
      return jsonb_build_object('success', false, 'message', 'Only Admin can edit existing shops.');
    end if;

    update public.shops
    set name = v_clean_name, area = v_clean_area, phone = v_clean_phone
    where id = btrim(p_id)
    returning * into v_shop;

    if not found then
      return jsonb_build_object('success', false, 'message', 'Shop not found.');
    end if;
  else
    select coalesce(max(nullif(regexp_replace(id, '\D', '', 'g'), '')::bigint), 0)
      into v_max_num
    from public.shops;
    v_new_id := 'SHP-' || lpad((v_max_num + 1)::text, 2, '0');

    insert into public.shops (id, name, area, phone, added_by)
    values (v_new_id, v_clean_name, v_clean_area, v_clean_phone, v_profile.name)
    returning * into v_shop;
  end if;

  return jsonb_build_object(
    'success', true,
    'shop', jsonb_build_object(
      'id', v_shop.id, 'name', v_shop.name, 'area', v_shop.area,
      'phone', v_shop.phone, 'addedBy', v_shop.added_by, 'createdAt', v_shop.created_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. FUNCTION PERMISSIONS (Least privilege)
-- ----------------------------------------------------------------------------

revoke all on function public.get_login_options() from public;
grant execute on function public.get_login_options() to anon, authenticated;

revoke all on function public.get_public_branding() from public;
grant execute on function public.get_public_branding() to anon, authenticated;

revoke all on function public.is_active_admin() from public;
grant execute on function public.is_active_admin() to authenticated;

revoke all on function public.is_active_salesperson() from public;
grant execute on function public.is_active_salesperson() to authenticated;

revoke all on function public.is_active_user() from public;
grant execute on function public.is_active_user() to authenticated;

revoke all on function public.submit_order(text, jsonb, text) from public;
grant execute on function public.submit_order(text, jsonb, text) to authenticated;

revoke all on function public.admin_edit_order(text, text, text, jsonb) from public;
grant execute on function public.admin_edit_order(text, text, text, jsonb) to authenticated;

revoke all on function public.admin_cancel_order(text, text) from public;
grant execute on function public.admin_cancel_order(text, text) to authenticated;

revoke all on function public.admin_save_product(text, text, text, text, numeric, numeric, text) from public;
grant execute on function public.admin_save_product(text, text, text, text, numeric, numeric, text) to authenticated;

revoke all on function public.admin_adjust_stock(text, numeric, text) from public;
grant execute on function public.admin_adjust_stock(text, numeric, text) to authenticated;

revoke all on function public.admin_import_products(jsonb, text) from public;
grant execute on function public.admin_import_products(jsonb, text) to authenticated;

revoke all on function public.save_shop_record(text, text, text, text) from public;
grant execute on function public.save_shop_record(text, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. ENABLE SUPABASE REALTIME FOR LIVE UPDATES
-- ----------------------------------------------------------------------------

do $$
declare
  tbl text;
begin
  foreach tbl in array array['products', 'orders', 'shops', 'profiles', 'app_settings']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
