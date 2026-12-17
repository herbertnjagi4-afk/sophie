-- Sophie Adventures - Supabase Schema
-- Run this script in your Supabase Dashboard -> SQL Editor

create extension if not exists pgcrypto;

-- 1. Site Contents (single row id = 1)
create table if not exists public.site_contents (
  id integer primary key default 1 check (id = 1),
  brand_name text not null default 'Sophie Adventures',
  hero_headline text not null default 'Karibu. See Kenya with Sophie.',
  hero_subtitle text not null default '',
  hero_primary_cta text not null default 'Plan my trip',
  hero_secondary_cta text not null default 'Browse tours',
  tours_heading text not null default 'Pick your kind of adventure',
  gallery_heading text not null default 'Moments from the trail',
  gallery_subtitle text not null default 'Recent mornings across Kenya''s parks, reserves, and coast.',
  plan_heading text not null default 'Build your trip, then send it to Sophie',
  contact_heading text not null default 'Sophie Adventures',
  contact_subtitle text not null default 'Ask about dates, routes or prices.',
  updated_at timestamptz not null default now()
);

-- 2. Contact Information (single row id = 1)
create table if not exists public.contact_info (
  id integer primary key default 1 check (id = 1),
  whatsapp text not null default '',
  email text not null default '',
  phone_display text not null default '',
  phone_labels jsonb not null default '[]'::jsonb,
  location text not null default 'Nairobi, Kenya',
  hours text not null default 'Daily, 7:00 AM - 8:00 PM EAT',
  updated_at timestamptz not null default now()
);

alter table public.contact_info
  add column if not exists phone_labels jsonb not null default '[]'::jsonb;

-- 3. Social Media Links
create table if not exists public.social_links (
  id uuid primary key default gen_random_uuid(),
  platform text not null,
  label text not null,
  url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 4. Safari Gallery Items
create table if not exists public.gallery_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  location text not null default '',
  caption text not null default '',
  image_url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 5. Tours
create table if not exists public.tours (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  duration text not null,
  description text not null,
  color_top text not null default '#f7a23b',
  color_bottom text not null default '#8a3b1f',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 6. Adverts & Promotional Offers
create table if not exists public.adverts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  badge text not null default '',
  summary text not null,
  offer_text text not null default '',
  cta_label text not null default 'Book this offer',
  cta_url text not null default '',
  image_url text not null default '',
  accent_color text not null default '#b81f34',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 7. Kenya Tour Trends Posts
create table if not exists public.trend_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  region text not null default 'Kenya',
  season_tag text not null default '',
  summary text not null default '',
  body text not null,
  image_url text not null default '',
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

-- 8. Admin Passcode Hash (server-only access; RLS blocks public access)
create table if not exists public.admin_config (
  id integer primary key default 1 check (id = 1),
  passcode_hash text not null,
  updated_at timestamptz not null default now()
);

-- 9. Connected Facebook Pages (server-only access; RLS blocks public access)
create table if not exists public.facebook_pages (
  id uuid primary key default gen_random_uuid(),
  page_id text not null unique,
  page_name text not null,
  page_category text not null default '',
  page_url text not null default '',
  picture_url text not null default '',
  page_access_token text not null,
  connection_type text not null default 'oauth',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security on all tables
alter table public.site_contents enable row level security;
alter table public.contact_info enable row level security;
alter table public.social_links enable row level security;
alter table public.gallery_items enable row level security;
alter table public.tours enable row level security;
alter table public.adverts enable row level security;
alter table public.trend_posts enable row level security;
alter table public.admin_config enable row level security;
alter table public.facebook_pages enable row level security;

-- Public read access for public content tables (all writes go through the server using service_role)
drop policy if exists "Public read site_contents" on public.site_contents;
create policy "Public read site_contents"
  on public.site_contents for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read contact_info" on public.contact_info;
create policy "Public read contact_info"
  on public.contact_info for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read social_links" on public.social_links;
create policy "Public read social_links"
  on public.social_links for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read gallery_items" on public.gallery_items;
create policy "Public read gallery_items"
  on public.gallery_items for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read tours" on public.tours;
create policy "Public read tours"
  on public.tours for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read adverts" on public.adverts;
create policy "Public read adverts"
  on public.adverts for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read trend_posts" on public.trend_posts;
create policy "Public read trend_posts"
  on public.trend_posts for select
  to anon, authenticated
  using (true);

-- Storage bucket for uploaded gallery photos
insert into storage.buckets (id, name, public)
values ('gallery', 'gallery', true)
on conflict (id) do nothing;

drop policy if exists "Public read gallery storage" on storage.objects;
create policy "Public read gallery storage"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'gallery');

-- Seed initial site contents and contacts
insert into public.site_contents (id) values (1) on conflict (id) do nothing;
insert into public.contact_info (id) values (1) on conflict (id) do nothing;

-- Seed default tours only if empty
insert into public.tours (name, category, duration, description, color_top, color_bottom, sort_order)
select * from (
  values
    ('Maasai Mara safari', 'Wildlife', '3 to 4 days', 'Big cats on open plains. The wildebeest migration usually passes between July and October.', '#f7a23b', '#8a3b1f', 1),
    ('Amboseli elephants', 'Wildlife', '2 to 3 days', 'Large elephant herds, with Kilimanjaro behind them on a clear morning.', '#8fb8e8', '#4a5a3a', 2),
    ('Nairobi in a day', 'City and culture', '1 day', 'Nairobi National Park, the Giraffe Centre and a local lunch.', '#b9a6e0', '#3d3566', 3),
    ('Diani beach escape', 'Coast', '3 to 5 days', 'White sand, dhow sailing and Swahili cooking on the south coast.', '#7fe0dc', '#0f6f86', 4),
    ('Lake Nakuru and rhinos', 'Wildlife', '1 to 2 days', 'A Rift Valley park known for rhinos and abundant birdlife.', '#f4a6b8', '#2f5d6b', 5),
    ('Hell''s Gate on two wheels', 'Active', '1 day', 'Cycle among zebra and walk the gorges near Lake Naivasha.', '#ffd27a', '#a2452a', 6)
) as seed(name, category, duration, description, color_top, color_bottom, sort_order)
where not exists (select 1 from public.tours limit 1);
