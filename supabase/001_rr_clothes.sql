-- RR Clothes dentro del proyecto de Supabase de Fuera de Serie.
-- Todo lleva prefijo rr_ (tablas, funciones, buckets y el secreto de Telegram):
-- no toca ninguna tabla ni función de Fuera de Serie.

------------------------------------------------------------------------------
-- Admins
------------------------------------------------------------------------------
create table public.rr_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.rr_admins enable row level security;
create policy "rr_admins: read self" on public.rr_admins for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.rr_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rr_admins where user_id = (select auth.uid()));
$$;

------------------------------------------------------------------------------
-- Productos (igual que FDS + lanzamiento, edición numerada y personalizable)
------------------------------------------------------------------------------
create table public.rr_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null check (char_length(name) between 1 and 80),
  category text not null check (char_length(category) between 1 and 40),
  slot text not null default 'none' check (slot in ('top','layer','cap','bottom','none')),
  price integer not null check (price >= 0),
  compare_at integer check (compare_at is null or compare_at > 0),
  tag text not null default '' check (char_length(tag) <= 24),
  description text not null default '' check (char_length(description) <= 600),
  details text[] not null default '{}',
  sizes text[] not null default '{}',
  sold_out text[] not null default '{}',
  colors jsonb not null default '[]' check (jsonb_typeof(colors) = 'array'),
  guide jsonb not null default '[]' check (jsonb_typeof(guide) = 'array'),
  active boolean not null default true,
  sort integer not null default 0,
  featured boolean not null default false,
  stock jsonb check (stock is null or jsonb_typeof(stock) = 'object'),
  gender text not null default 'unisex' check (gender in ('mujer','hombre','unisex')),
  model_images jsonb not null default '{}',
  release_at timestamptz,                         -- drop: se ve hasta esta fecha
  edition_size integer check (edition_size is null or edition_size between 1 and 100000), -- "Quedan X de N"
  customizable boolean not null default false,    -- nombre o número en la espalda
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.rr_products enable row level security;
create policy "rr_products: public reads released" on public.rr_products for select to anon, authenticated
  using ((active and (release_at is null or release_at <= now())) or (select private.rr_is_admin()));
create policy "rr_products: admin inserts" on public.rr_products for insert to authenticated with check ((select private.rr_is_admin()));
create policy "rr_products: admin updates" on public.rr_products for update to authenticated using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));
create policy "rr_products: admin deletes" on public.rr_products for delete to authenticated using ((select private.rr_is_admin()));
create trigger rr_products_touch before update on public.rr_products for each row execute function public.touch_updated_at();

create table public.rr_product_costs (
  product_id uuid primary key references public.rr_products(id) on delete cascade,
  cost integer not null default 0 check (cost >= 0),
  updated_at timestamptz not null default now()
);
alter table public.rr_product_costs enable row level security;
create policy "rr_costs: admin all" on public.rr_product_costs for all to authenticated
  using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Ajustes de la tienda
------------------------------------------------------------------------------
create table public.rr_store_settings (
  id integer primary key default 1 check (id = 1),
  name text not null default 'RR Clothes',
  whatsapp text not null default '' check (whatsapp ~ '^[0-9]*$'),
  instagram text not null default '',
  free_shipping integer not null default 1500 check (free_shipping >= 0),
  fit_discount numeric not null default 0.10 check (fit_discount >= 0 and fit_discount < 0.9),
  site_url text not null default '',
  telegram_chat_id text not null default '',
  drop_name text not null default '' check (char_length(drop_name) <= 40),
  drop_at timestamptz,
  drop_note text not null default '' check (char_length(drop_note) <= 140),
  custom_price integer not null default 150 check (custom_price >= 0),
  custom_max integer not null default 12 check (custom_max between 1 and 20),
  scratch_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.rr_store_settings (id) values (1);
alter table public.rr_store_settings enable row level security;
create policy "rr_settings: public reads" on public.rr_store_settings for select to anon, authenticated using (true);
create policy "rr_settings: admin updates" on public.rr_store_settings for update to authenticated
  using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Cupones (rasca y gana)
------------------------------------------------------------------------------
create table public.rr_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{3,20}$'),
  kind text not null default 'pct' check (kind in ('pct','envio')),
  value integer not null default 10 check (value between 0 and 90),
  uses_left integer check (uses_left is null or uses_left >= 0),  -- null = sin límite
  used integer not null default 0,
  in_scratch boolean not null default true,   -- puede salir en el rasca y gana
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.rr_coupons enable row level security;
create policy "rr_coupons: admin all" on public.rr_coupons for all to authenticated
  using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Pedidos
------------------------------------------------------------------------------
create table public.rr_orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  subtotal integer not null check (subtotal >= 0),
  discount integer not null default 0 check (discount >= 0),
  coupon text not null default '',
  coupon_discount integer not null default 0 check (coupon_discount >= 0),
  free_shipping boolean not null default false,
  total integer not null check (total >= 0),
  status text not null default 'nuevo' check (status in ('nuevo','confirmado','enviado','entregado','cancelado')),
  stock_applied boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.rr_orders enable row level security;
create policy "rr_orders: admin reads" on public.rr_orders for select to authenticated using ((select private.rr_is_admin()));
create policy "rr_orders: admin updates" on public.rr_orders for update to authenticated using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));
create policy "rr_orders: admin deletes" on public.rr_orders for delete to authenticated using ((select private.rr_is_admin()));

create table public.rr_expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null default current_date,
  kind text not null default 'gasto' check (kind in ('gasto','inversion')),
  category text not null check (char_length(category) between 1 and 40),
  amount integer not null check (amount > 0),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
alter table public.rr_expenses enable row level security;
create policy "rr_expenses: admin all" on public.rr_expenses for all to authenticated
  using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Lista de "Avísame" del drop
------------------------------------------------------------------------------
create table public.rr_waitlist (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  contact text not null check (char_length(contact) between 3 and 80),
  drop_name text not null default '' check (char_length(drop_name) <= 40),
  created_at timestamptz not null default now()
);
alter table public.rr_waitlist enable row level security;
create policy "rr_waitlist: anyone signs up" on public.rr_waitlist for insert to anon, authenticated with check (true);
create policy "rr_waitlist: admin reads" on public.rr_waitlist for select to authenticated using ((select private.rr_is_admin()));
create policy "rr_waitlist: admin deletes" on public.rr_waitlist for delete to authenticated using ((select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Pared de la banda (fotos de clientes; se publican hasta que el admin aprueba)
------------------------------------------------------------------------------
create table public.rr_wall (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  handle text not null default '' check (char_length(handle) <= 40),
  image_path text not null check (image_path ~ '^wall/[A-Za-z0-9._-]{8,80}$'),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.rr_wall enable row level security;
create policy "rr_wall: anyone submits pending" on public.rr_wall for insert to anon, authenticated with check (approved = false);
create policy "rr_wall: public reads approved" on public.rr_wall for select to anon, authenticated using (approved or (select private.rr_is_admin()));
create policy "rr_wall: admin updates" on public.rr_wall for update to authenticated using ((select private.rr_is_admin())) with check ((select private.rr_is_admin()));
create policy "rr_wall: admin deletes" on public.rr_wall for delete to authenticated using ((select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Fotos (buckets propios)
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('rr-products', 'rr-products', true, 3145728, array['image/webp','image/png','image/jpeg']),
  ('rr-wall', 'rr-wall', true, 5242880, array['image/webp','image/png','image/jpeg']);

create policy "rr product images: admin inserts" on storage.objects for insert to authenticated
  with check (bucket_id = 'rr-products' and (select private.rr_is_admin()));
create policy "rr product images: admin updates" on storage.objects for update to authenticated
  using (bucket_id = 'rr-products' and (select private.rr_is_admin()));
create policy "rr product images: admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'rr-products' and (select private.rr_is_admin()));
create policy "rr wall: anyone uploads" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'rr-wall' and (storage.foldername(name))[1] = 'wall');
create policy "rr wall: admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'rr-wall' and (select private.rr_is_admin()));

------------------------------------------------------------------------------
-- Inventario al confirmar / cancelar pedidos
------------------------------------------------------------------------------
create or replace function private.rr_move_stock(p_items jsonb, p_dir integer) returns void
language plpgsql security definer set search_path = '' as $$
declare it jsonb; pt jsonb;
begin
  for it in select * from jsonb_array_elements(p_items) loop
    if it->>'type' = 'fit' then
      for pt in select * from jsonb_array_elements(it->'parts') loop
        update public.rr_products p set stock = jsonb_set(p.stock, array[pt->>'color', pt->>'size'],
          to_jsonb(greatest(0, private.stock_left(p.stock, pt->>'color', pt->>'size') + p_dir * (it->>'qty')::int)))
        where p.slug = pt->>'slug' and private.stock_left(p.stock, pt->>'color', pt->>'size') is not null;
      end loop;
    else
      update public.rr_products p set stock = jsonb_set(p.stock, array[it->>'color', it->>'size'],
        to_jsonb(greatest(0, private.stock_left(p.stock, it->>'color', it->>'size') + p_dir * (it->>'qty')::int)))
      where p.slug = it->>'slug' and private.stock_left(p.stock, it->>'color', it->>'size') is not null;
    end if;
  end loop;
end $$;

create or replace function private.rr_order_stock_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if new.status in ('confirmado','enviado','entregado') and not old.stock_applied then
      perform private.rr_move_stock(new.items, -1); new.stock_applied := true;
    elsif new.status in ('nuevo','cancelado') and old.stock_applied then
      perform private.rr_move_stock(new.items, 1); new.stock_applied := false;
    end if;
  end if;
  return new;
end $$;

create or replace function private.rr_order_delete_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.stock_applied then perform private.rr_move_stock(old.items, 1); end if;
  return old;
end $$;

create trigger rr_orders_stock before update on public.rr_orders for each row execute function private.rr_order_stock_trigger();
create trigger rr_orders_stock_delete before delete on public.rr_orders for each row execute function private.rr_order_delete_trigger();

------------------------------------------------------------------------------
-- Telegram (secreto propio: rr_telegram_bot_token)
------------------------------------------------------------------------------
create or replace function private.rr_tg_token() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'rr_telegram_bot_token' order by created_at desc limit 1;
$$;

create or replace function private.rr_tg_send(p_method text, p_body jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_token text := private.rr_tg_token();
begin
  if v_token is null then return null; end if;
  return net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/' || p_method,
    body := p_body, headers := jsonb_build_object('Content-Type', 'application/json'));
end $$;

create or replace function private.rr_notify_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_chat text; v_site text; v_txt text; v_media jsonb := '[]'::jsonb; it jsonb; pt jsonb; v_img text;
begin
  select telegram_chat_id, rtrim(site_url, '/') into v_chat, v_site from public.rr_store_settings where id = 1;
  if coalesce(v_chat, '') = '' or private.rr_tg_token() is null then return new; end if;
  select string_agg(case when it2->>'type' = 'fit'
      then '• Fit (' || (it2->>'size') || ') ×' || (it2->>'qty') || ': ' ||
           (select string_agg((pt2->>'name') || ' ' || (pt2->>'color_name'), ' + ') from jsonb_array_elements(it2->'parts') pt2)
      else '• ' || (it2->>'name') || ' ' || (it2->>'color_name') || ', talla ' || (it2->>'size') || ' ×' || (it2->>'qty')
           || case when coalesce(it2->>'custom', '') <> '' then ' · Espalda: "' || (it2->>'custom') || '"' else '' end end, E'\n')
    into v_txt from jsonb_array_elements(new.items) it2;
  v_txt := '🛍️ Pedido nuevo ' || new.code || E'\n\n' || coalesce(v_txt, '') || E'\n\n' ||
    case when new.discount > 0 then 'Ahorro por fit: −' || private.money(new.discount) || E'\n' else '' end ||
    case when new.coupon <> '' then 'Cupón ' || new.coupon || case when new.free_shipping then ': envío gratis' else ': −' || private.money(new.coupon_discount) end || E'\n' else '' end ||
    'Total: ' || private.money(new.total) || E'\n\n' || v_site || '/pedido/?id=' || new.id;
  perform private.rr_tg_send('sendMessage', jsonb_build_object('chat_id', v_chat, 'text', v_txt, 'disable_web_page_preview', true));
  for it in select * from jsonb_array_elements(new.items) loop
    if it->>'type' = 'fit' then
      for pt in select * from jsonb_array_elements(it->'parts') loop
        v_img := pt->>'image';
        v_media := v_media || jsonb_build_object('type', 'photo',
          'media', case when v_img ~ '^https?://' then v_img else v_site || '/' || v_img end,
          'caption', (pt->>'name') || ' ' || (pt->>'color_name') || ' · ' || (pt->>'size') || ' ×' || (it->>'qty'));
      end loop;
    else
      v_img := it->>'image';
      v_media := v_media || jsonb_build_object('type', 'photo',
        'media', case when v_img ~ '^https?://' then v_img else v_site || '/' || v_img end,
        'caption', (it->>'name') || ' ' || (it->>'color_name') || ' · ' || (it->>'size') || ' ×' || (it->>'qty'));
    end if;
  end loop;
  if jsonb_array_length(v_media) = 1 then
    perform private.rr_tg_send('sendPhoto', jsonb_build_object('chat_id', v_chat, 'photo', v_media->0->>'media', 'caption', v_media->0->>'caption'));
  elsif jsonb_array_length(v_media) > 1 then
    perform private.rr_tg_send('sendMediaGroup', jsonb_build_object('chat_id', v_chat,
      'media', (select jsonb_agg(m) from (select m from jsonb_array_elements(v_media) m limit 10) s)));
  end if;
  return new;
exception when others then
  return new;
end $$;
create trigger rr_orders_notify after insert on public.rr_orders for each row execute function private.rr_notify_order();

create or replace function public.rr_telegram_set_token(p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.rr_is_admin() then raise exception 'No autorizado'; end if;
  p_token := trim(p_token);
  if p_token !~ '^[0-9]{6,12}:[A-Za-z0-9_-]{30,50}$' then raise exception 'Ese token no tiene el formato de Telegram'; end if;
  select id into v_id from vault.secrets where name = 'rr_telegram_bot_token' limit 1;
  if v_id is null then perform vault.create_secret(p_token, 'rr_telegram_bot_token', 'Bot de avisos de pedidos RR Clothes');
  else perform vault.update_secret(v_id, p_token); end if;
  update public.rr_store_settings set telegram_chat_id = '' where id = 1;
  return json_build_object('ok', true);
end $$;

create or replace function public.rr_telegram_status() returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.rr_is_admin() then raise exception 'No autorizado'; end if;
  return json_build_object('has_token', private.rr_tg_token() is not null,
    'chat_id', (select telegram_chat_id from public.rr_store_settings where id = 1));
end $$;

create or replace function public.rr_telegram_connect_start() returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_token text := private.rr_tg_token();
begin
  if not private.rr_is_admin() then raise exception 'No autorizado'; end if;
  if v_token is null then raise exception 'Primero guarda el token del bot'; end if;
  return net.http_get(url := 'https://api.telegram.org/bot' || v_token || '/getUpdates?limit=20');
end $$;

create or replace function public.rr_telegram_connect_finish(p_req bigint) returns json
language plpgsql security definer set search_path = '' as $$
declare v_body jsonb; v_chat jsonb;
begin
  if not private.rr_is_admin() then raise exception 'No autorizado'; end if;
  select content::jsonb into v_body from net._http_response where id = p_req;
  if v_body is null then return json_build_object('pending', true); end if;
  if coalesce((v_body->>'ok')::boolean, false) is not true then
    return json_build_object('ok', false, 'error', 'Telegram rechazó el token. Revisa que lo copiaste completo.');
  end if;
  select coalesce(u->'message'->'chat', u->'my_chat_member'->'chat') into v_chat
    from jsonb_array_elements(v_body->'result') u order by (u->>'update_id')::bigint desc limit 1;
  if v_chat is null then
    return json_build_object('ok', false, 'error', 'El bot no ha recibido mensajes. Ábrelo en Telegram, toca Iniciar y vuelve a intentar.');
  end if;
  update public.rr_store_settings set telegram_chat_id = v_chat->>'id' where id = 1;
  perform private.rr_tg_send('sendMessage', jsonb_build_object('chat_id', v_chat->>'id',
    'text', '✅ Listo. Aquí te van a llegar los pedidos de RR Clothes, con fotos.'));
  return json_build_object('ok', true, 'name', coalesce(v_chat->>'first_name', v_chat->>'title', ''));
end $$;

create or replace function public.rr_telegram_test() returns json
language plpgsql security definer set search_path = '' as $$
declare v_chat text;
begin
  if not private.rr_is_admin() then raise exception 'No autorizado'; end if;
  select telegram_chat_id into v_chat from public.rr_store_settings where id = 1;
  if coalesce(v_chat, '') = '' then raise exception 'Telegram no está conectado'; end if;
  perform private.rr_tg_send('sendMessage', jsonb_build_object('chat_id', v_chat, 'text', '🔔 Prueba de aviso: así te llegan los pedidos nuevos de RR Clothes.'));
  return json_build_object('ok', true);
end $$;

------------------------------------------------------------------------------
-- Rasca y gana / cupones (los clientes nunca leen la tabla de cupones)
------------------------------------------------------------------------------
create or replace function public.rr_scratch() returns json
language plpgsql volatile security definer set search_path = '' as $$
declare c public.rr_coupons;
begin
  if not coalesce((select scratch_enabled from public.rr_store_settings where id = 1), false) then
    return json_build_object('none', true);
  end if;
  select * into c from public.rr_coupons
    where active and in_scratch and (uses_left is null or uses_left > 0)
    order by random() limit 1;
  if not found then return json_build_object('none', true); end if;
  return json_build_object('code', c.code, 'kind', c.kind, 'value', c.value);
end $$;

create or replace function public.rr_check_coupon(p_code text) returns json
language sql stable security definer set search_path = '' as $$
  select coalesce((select json_build_object('ok', true, 'code', code, 'kind', kind, 'value', value)
    from public.rr_coupons where code = upper(trim(p_code)) and active and (uses_left is null or uses_left > 0)),
    json_build_object('ok', false));
$$;

------------------------------------------------------------------------------
-- Crear pedido (precios, tallas, inventario, personalización y cupón se validan aquí)
------------------------------------------------------------------------------
create or replace function public.rr_create_order(p_lines jsonb, p_coupon text default '') returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_line jsonb; v_part jsonb; v_prod public.rr_products; v_color jsonb; v_set public.rr_store_settings;
  v_items jsonb := '[]'::jsonb; v_parts jsonb; v_slots text[];
  v_qty int; v_size text; v_psize text; v_unit int; v_base int; v_cost int; v_left int; v_custom text;
  v_sub int := 0; v_full int := 0; v_code text; v_id uuid;
  v_cp public.rr_coupons; v_cdisc int := 0; v_free boolean := false; v_ccode text := '';
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 30 then
    raise exception 'Pedido inválido';
  end if;
  select * into v_set from public.rr_store_settings where id = 1;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_qty := coalesce((v_line->>'qty')::int, 0);
    if v_qty < 1 or v_qty > 20 then raise exception 'Cantidad inválida'; end if;
    v_size := left(coalesce(v_line->>'size', ''), 12);

    if v_line->>'type' = 'fit' then
      if jsonb_typeof(v_line->'parts') <> 'array' or jsonb_array_length(v_line->'parts') not between 3 and 4 then raise exception 'Fit inválido'; end if;
      v_parts := '[]'::jsonb; v_base := 0; v_slots := '{}';
      for v_part in select * from jsonb_array_elements(v_line->'parts') loop
        select * into v_prod from public.rr_products where slug = v_part->>'slug' and active and (release_at is null or release_at <= now());
        if not found then raise exception 'Una prenda ya no está disponible'; end if;
        select c into v_color from jsonb_array_elements(v_prod.colors) c where c->>'key' = v_part->>'color';
        if v_color is null then raise exception 'Color no disponible'; end if;
        if v_prod.slot not in ('top','layer','cap','bottom') or v_prod.slot = any(v_slots) then raise exception 'Fit inválido'; end if;
        v_slots := v_slots || v_prod.slot;
        v_psize := case when array_length(v_prod.sizes, 1) = 1 then v_prod.sizes[1]
                        when coalesce(v_part->>'size', '') <> '' then left(v_part->>'size', 12) else v_size end;
        if not (v_psize = any(v_prod.sizes)) or v_psize = any(v_prod.sold_out) then raise exception 'Talla no disponible'; end if;
        v_left := private.stock_left(v_prod.stock, v_color->>'key', v_psize);
        if v_left is not null and v_left < v_qty then
          raise exception '%', case when v_left = 0 then v_prod.name || ' ' || (v_color->>'name') || ' talla ' || v_psize || ' está agotada'
            else 'Solo quedan ' || v_left || ' de ' || v_prod.name || ' ' || (v_color->>'name') || ' talla ' || v_psize end;
        end if;
        select coalesce(cost, 0) into v_cost from public.rr_product_costs where product_id = v_prod.id;
        v_parts := v_parts || jsonb_build_object('slug', v_prod.slug, 'name', v_prod.name, 'color', v_color->>'key',
          'color_name', v_color->>'name', 'image', v_color->>'image', 'price', v_prod.price, 'size', v_psize, 'cost', coalesce(v_cost, 0));
        v_base := v_base + v_prod.price;
      end loop;
      if not ('top' = any(v_slots)) then raise exception 'Fit inválido'; end if;
      v_unit := round(v_base * (1 - coalesce(v_set.fit_discount, 0)));
      v_items := v_items || jsonb_build_object('type','fit','parts',v_parts,'size',v_size,'qty',v_qty,'unit',v_unit,'base',v_base,'total',v_unit * v_qty);
      v_sub := v_sub + v_unit * v_qty; v_full := v_full + v_base * v_qty;
    else
      select * into v_prod from public.rr_products where slug = v_line->>'slug' and active and (release_at is null or release_at <= now());
      if not found then raise exception 'Una prenda ya no está disponible'; end if;
      select c into v_color from jsonb_array_elements(v_prod.colors) c where c->>'key' = v_line->>'color';
      if v_color is null then raise exception 'Color no disponible'; end if;
      if not (v_size = any(v_prod.sizes)) or v_size = any(v_prod.sold_out) then raise exception 'Talla no disponible'; end if;
      v_left := private.stock_left(v_prod.stock, v_color->>'key', v_size);
      if v_left is not null and v_left < v_qty then
        raise exception '%', case when v_left = 0 then v_prod.name || ' ' || (v_color->>'name') || ' talla ' || v_size || ' está agotada'
          else 'Solo quedan ' || v_left || ' de ' || v_prod.name || ' ' || (v_color->>'name') || ' talla ' || v_size end;
      end if;
      v_custom := upper(trim(coalesce(v_line->>'custom', '')));
      if v_custom <> '' then
        if not v_prod.customizable then raise exception 'Esa prenda no se puede personalizar'; end if;
        if char_length(v_custom) > v_set.custom_max or v_custom !~ '^[A-ZÁÉÍÓÚÑÜ0-9 .#&-]+$' then
          raise exception 'El texto de la espalda solo puede llevar letras y números (máximo % caracteres)', v_set.custom_max;
        end if;
      end if;
      v_unit := v_prod.price + case when v_custom <> '' then v_set.custom_price else 0 end;
      select coalesce(cost, 0) into v_cost from public.rr_product_costs where product_id = v_prod.id;
      v_items := v_items || jsonb_build_object('type','item','slug',v_prod.slug,'name',v_prod.name,'color',v_color->>'key',
        'color_name',v_color->>'name','image',v_color->>'image','size',v_size,'qty',v_qty,'unit',v_unit,
        'custom', v_custom, 'total',v_unit * v_qty,'cost',coalesce(v_cost, 0));
      v_sub := v_sub + v_unit * v_qty; v_full := v_full + v_unit * v_qty;
    end if;
  end loop;

  if coalesce(trim(p_coupon), '') <> '' then
    select * into v_cp from public.rr_coupons
      where code = upper(trim(p_coupon)) and active and (uses_left is null or uses_left > 0) for update;
    if not found then raise exception 'Ese cupón ya no es válido'; end if;
    v_ccode := v_cp.code;
    if v_cp.kind = 'envio' then v_free := true; else v_cdisc := round(v_sub * v_cp.value / 100.0); end if;
    update public.rr_coupons set used = used + 1, uses_left = case when uses_left is null then null else uses_left - 1 end where id = v_cp.id;
  end if;

  loop
    v_code := 'RR-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
    exit when not exists (select 1 from public.rr_orders where code = v_code);
  end loop;

  insert into public.rr_orders (code, items, subtotal, discount, coupon, coupon_discount, free_shipping, total)
  values (v_code, v_items, v_full, v_full - v_sub, v_ccode, v_cdisc, v_free, v_sub - v_cdisc) returning id into v_id;

  return json_build_object('id', v_id, 'code', v_code, 'total', v_sub - v_cdisc, 'discount', v_full - v_sub,
    'coupon', v_ccode, 'coupon_discount', v_cdisc, 'free_shipping', v_free);
end $$;

create or replace function public.rr_get_order(p_id uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('code', o.code, 'subtotal', o.subtotal, 'discount', o.discount, 'total', o.total,
    'coupon', o.coupon, 'coupon_discount', o.coupon_discount, 'free_shipping', o.free_shipping,
    'status', o.status, 'created_at', o.created_at,
    'items', (select coalesce(jsonb_agg(
        case when it->>'type' = 'fit'
          then (it - 'base') || jsonb_build_object('parts', (select jsonb_agg(pt - 'cost') from jsonb_array_elements(it->'parts') pt))
          else it - 'cost' end), '[]'::jsonb)
      from jsonb_array_elements(o.items) it))
  from public.rr_orders o where o.id = p_id;
$$;

-- Los clientes pueden hacer pedidos, ver su pedido, rascar y revisar cupones; lo de Telegram solo el admin.
revoke execute on function public.rr_telegram_set_token(text), public.rr_telegram_status(), public.rr_telegram_connect_start(), public.rr_telegram_connect_finish(bigint), public.rr_telegram_test() from public, anon;
grant execute on function public.rr_telegram_set_token(text), public.rr_telegram_status(), public.rr_telegram_connect_start(), public.rr_telegram_connect_finish(bigint), public.rr_telegram_test() to authenticated;

-- Admin inicial: las mismas cuentas que ya son admin de Fuera de Serie.
insert into public.rr_admins (user_id) select user_id from public.admins on conflict do nothing;
