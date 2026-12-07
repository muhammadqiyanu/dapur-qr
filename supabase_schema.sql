-- ==========================================
-- 1. TABEL DAFTAR MENU (menus)
-- ==========================================
create table if not exists menus (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  category text not null check (category in ('Coffee', 'Non-Coffee', 'Food', 'Snack')),
  price integer not null check (price >= 0),
  description text,
  image_url text,
  is_available boolean default true,
  created_at timestamp with time zone default now()
);

-- ==========================================
-- 2. TABEL PESANAN UTAMA (orders)
-- ==========================================
create table if not exists orders (
  id uuid default gen_random_uuid() primary key,
  table_number text not null,
  customer_name text not null,
  payment_method text not null check (payment_method in ('QRIS', 'CASH')),
  payment_status text default 'UNPAID' check (payment_status in ('UNPAID', 'PAID')),
  order_status text default 'PENDING' check (order_status in ('PENDING', 'COOKING', 'SERVED')),
  total_amount integer not null check (total_amount >= 0),
  created_at timestamp with time zone default now()
);

-- ==========================================
-- 3. TABEL RINCIAN ITEM PESANAN (order_items)
-- ==========================================
create table if not exists order_items (
  id uuid default gen_random_uuid() primary key,
  order_id uuid references orders(id) on delete cascade not null,
  menu_id uuid references menus(id) on delete set null,
  menu_name text not null,
  quantity integer not null check (quantity > 0),
  notes text,
  subtotal integer not null check (subtotal >= 0)
);

-- ==========================================
-- 4. AKTIFKAN SUPABASE REALTIME UNTUK ORDERS
-- ==========================================
alter publication supabase_realtime add table orders;

-- ==========================================
-- 5. KEBIJAKAN ROW LEVEL SECURITY (RLS)
-- ==========================================
alter table menus enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;

create policy "Public read menus" on menus for select using (true);
create policy "Public manage menus" on menus for all using (true) with check (true);

create policy "Public read orders" on orders for select using (true);
create policy "Public insert orders" on orders for insert with check (true);
create policy "Public update orders" on orders for update using (true);

create policy "Public read order_items" on order_items for select using (true);
create policy "Public insert order_items" on order_items for insert with check (true);

-- ==========================================
-- 6. SEED DATA DUMMY MENU CAFE
-- ==========================================
insert into menus (name, category, price, description, image_url, is_available) values
('Kopi Susu Gula Aren', 'Coffee', 22000, 'Espresso house blend dengan susu segar dan gula aren organik.', 'https://images.unsplash.com/photo-1541167760496-1628856ab772?auto=format&fit=crop&w=600&q=80', true),
('Caramel Macchiato Iced', 'Coffee', 28000, 'Espresso lembut berlapis susu dingin dan saus karamel.', 'https://images.unsplash.com/photo-1485808191679-5f86510681a2?auto=format&fit=crop&w=600&q=80', true),
('Matcha Oat Latte', 'Non-Coffee', 29000, 'Pure Uji Matcha Jepang berpadu dengan susu oat creamy.', 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=600&q=80', true),
('Lychee Iced Tea', 'Non-Coffee', 20000, 'Teh melati dingin dengan buah leci segar.', 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=600&q=80', true),
('Chicken Katsu Curry Rice', 'Food', 38000, 'Nasi hangat dengan ayam katsu renyah dan saus kari Jepang.', 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=600&q=80', true),
('Truffle French Fries', 'Snack', 24000, 'Kentang goreng renyah dengan minyak truffle dan taburan keju parmesan.', 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=600&q=80', true);
