-- 0125 (Nuara L-105): Laba per Merek untuk kartu baru di Laporan.
--
-- Keputusan Pemilik P53.1 dan P53.3 (PRD F-12.7, AFD F-12 butir 10): satu baris per merek dengan jumlah
-- unit, omzet, dan laba; periode dan dasar tanggal sama dengan `category_profit`, sehingga jumlah semua
-- baris sama dengan jumlah kartu "Laba per Kategori Perangkat".
--
--   `brand_profit` = `category_profit` (0118: kueri 0116 + penjaga Pemilik) yang dikelompokkan menurut
--   merek, bukan jenis perangkat. Tanggal Diambil, rumus omzet dan modal, dan perlakuan tiket Dibatalkan
--   (DP yang ditahan dan modal yang tertahan ikut, tanpa menambah unit) tidak diubah sedikit pun.
--   Yang baru hanya pengelompokan:
--     - Merek digabung tanpa membedakan huruf besar kecil dan spasi ("Asus", "ASUS", " asus " satu baris),
--       sama dengan `key()` di `lib/business/deviceBrand.ts`. Ejaan yang tampil = yang paling sering dipakai
--       pada tiket di hasil itu; bila sama banyak, urutan kode karakter yang menang (cermin klien memakai
--       aturan yang sama).
--     - Merek kosong keluar sebagai '' (klien menamainya "Tanpa merek", sehingga fungsi ini tidak membawa
--       teks layar) dan selalu di baris terakhir, lalu laba terbesar dulu.
--     - `p_category` opsional menyaring satu jenis perangkat (nama seperti yang keluar dari
--       `category_profit`, termasuk 'Lainnya' untuk jenis kosong); NULL = semua jenis.
--
-- Hanya Pemilik (seperti 0118 E): laba dan modal. Hanya fungsi; tanpa perubahan tabel. Idempoten.

create or replace function brand_profit(
  p_org_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_outlet_id uuid default null,
  p_category text default null
) returns table (
  brand text,
  units bigint,
  revenue numeric,
  profit numeric
)
language plpgsql stable security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if auth.uid() is not null and not is_org_owner(p_org_id) then
    raise exception 'Laba per merek hanya untuk Pemilik.' using errcode = '42501';
  end if;
  return query
  with done as (
    select
      btrim(regexp_replace(coalesce(s.brand, ''), '\s+', ' ', 'g')) as brand,
      coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as final_cost,
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
      ), 0) as cost,
      coalesce(
        s.picked_up_at,
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'edit' and h->>'note' = 'Barang diambil pelanggan'),
        s.updated_at
      ) as done_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and s.status in ('selesai', 'lunas')
      and s.picked_up
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
      and (p_category is null or coalesce(nullif(trim(s.category), ''), 'Lainnya') = p_category)
      and (s.picked_up_at >= p_from or (s.picked_up_at is null and s.updated_at >= p_from))
  ),
  cancelled as (
    select
      btrim(regexp_replace(coalesce(s.brand, ''), '\s+', ' ', 'g')) as brand,
      greatest(0, coalesce(s.down_payment, 0) - coalesce((
        select sum(e.amount) from expenses e
         where e.org_id = s.org_id and e.deleted_at is null
           and e.description = 'Refund DP servis ' || s.service_no
      ), 0)) as kept,
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
        where sp->>'kind' = 'manual' or coalesce((sp->>'deducted')::boolean, false)
      ), 0) as cost,
      coalesce(
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'batal'),
        s.updated_at
      ) as done_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and s.status = 'batal'
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
      and (p_category is null or coalesce(nullif(trim(s.category), ''), 'Lainnya') = p_category)
      and s.updated_at >= p_from
  ),
  ticket_rows as (
    select d.brand, 1 as unit, d.final_cost as revenue, d.final_cost - d.cost as profit
      from done d where d.done_at >= p_from and d.done_at < p_to
    union all
    select c.brand, 0, c.kept, c.kept - c.cost
      from cancelled c
     where c.done_at >= p_from and c.done_at < p_to and (c.kept > 0 or c.cost > 0)
  ),
  spelling as (
    select lower(r.brand) as k, r.brand, count(*) as n
      from ticket_rows r
     where r.brand <> ''
     group by lower(r.brand), r.brand
  ),
  shown as (
    select distinct on (sp.k) sp.k, sp.brand
      from spelling sp
     order by sp.k, sp.n desc, sp.brand collate "C"
  )
  select coalesce(min(sh.brand), '')::text, sum(r.unit)::bigint, sum(r.revenue), sum(r.profit)
  from ticket_rows r
  left join shown sh on sh.k = lower(r.brand)
  group by lower(r.brand)
  order by (lower(r.brand) = ''), 4 desc, min(sh.brand) collate "C";
end;
$$;

revoke all on function brand_profit(uuid, timestamptz, timestamptz, uuid, text) from public, anon;
grant execute on function brand_profit(uuid, timestamptz, timestamptz, uuid, text) to authenticated;
