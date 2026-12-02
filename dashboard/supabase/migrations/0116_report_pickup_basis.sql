-- 0116 (Nuara L-80): Laporan menurut tanggal Diambil, dan tiket per tahap menurut tanggal tahap itu.
--
-- Keputusan Pemilik P18.27, P18.39, P30 (PRD F-12.1 sampai F-12.3, AFD F-12, IPD G-32):
--
--   A. `category_profit` (Laporan dan Beranda): omzet dan biaya barang sebuah tiket masuk ke periode unit
--      DIAMBIL, bukan periode Selesai pertama. Contoh: HP Pak Budi Selesai 28 Nov, Diambil 3 Des masuk
--      Desember. Tiket Selesai atau Lunas yang belum diambil belum dihitung; tiket yang tanda ambilnya
--      dibatalkan keluar dari periode itu sampai diambil lagi. Tanggal Diambil = `picked_up_at`; baris lama
--      tanpa kolom itu memakai entri riwayat "Barang diambil pelanggan" terakhir, lalu `updated_at`.
--      Tiket Dibatalkan tidak berubah: periode Dibatalkan (DP yang ditahan dan biaya tertanggung). Rumus
--      uang (biaya final dikurangi diskon, modal seluruh baris biaya) tetap dari 0110.
--
--   B. `service_stage_counts`: jumlah tiket per tahap menurut TANGGAL tahap itu di dalam periode, bukan
--      status tiket sekarang. Tahap: masuk (`created_at`), selesai (`completed_at`, selain itu entri
--      riwayat selesai pertama), diambil (tiket bukan Dibatalkan yang `picked_up`), dibatalkan (entri
--      riwayat batal terakhir), dikembalikan (tiket Dibatalkan yang unitnya sudah diserahkan kembali,
--      tanggal `picked_up_at`). Tiket masuk 29 Okt dan selesai 3 Nov dihitung Masuk di Oktober dan
--      Selesai di November. SECURITY INVOKER: RLS dan cakupan cabang berlaku seperti RPC laporan lain.
--
-- Hanya fungsi; tanpa perubahan tabel. Idempoten.

create or replace function category_profit(
  p_org_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_outlet_id uuid default null
) returns table (
  category text,
  units bigint,
  revenue numeric,
  profit numeric
)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with done as (
    select
      coalesce(nullif(trim(s.category), ''), 'Lainnya') as category,
      coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as final_cost,
      -- Modal tiket = seluruh baris biaya (sparepart inventori + biaya
      -- dadakan), cermin serviceProfit() di aplikasi.
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
      ), 0) as cost,
      -- Tanggal Diambil (A).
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
      -- Penyaring murah: tanggal Diambil terisi dipakai apa adanya; tanpa itu, tiket yang tak tersentuh
      -- sejak sebelum rentang pasti diambil sebelum rentang.
      and (s.picked_up_at >= p_from or (s.picked_up_at is null and s.updated_at >= p_from))
  ),
  cancelled as (
    select
      coalesce(nullif(trim(s.category), ''), 'Lainnya') as category,
      greatest(0, coalesce(s.down_payment, 0) - coalesce((
        select sum(e.amount) from expenses e
         where e.org_id = s.org_id and e.deleted_at is null
           and e.description = 'Refund DP servis ' || s.service_no
      ), 0)) as kept,
      -- Hanya biaya yang tetap ditanggung: modal dadakan + part yang tidak
      -- kembali ke rak (deducted), cermin heldCost().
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
      and s.updated_at >= p_from
  ),
  ticket_rows as (
    select category, 1 as unit, final_cost as revenue, final_cost - cost as profit
      from done where done_at >= p_from and done_at < p_to
    union all
    select category, 0, kept, kept - cost
      from cancelled
     where done_at >= p_from and done_at < p_to and (kept > 0 or cost > 0)
  )
  select category, sum(unit)::bigint, sum(revenue), sum(profit)
  from ticket_rows
  group by category
  order by 4 desc;
$$;
grant execute on function category_profit(uuid, timestamptz, timestamptz, uuid) to authenticated;

create or replace function service_stage_counts(
  p_org_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_outlet_id uuid default null
) returns table (
  stage text,
  n bigint
)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with t as (
    select
      s.status,
      s.created_at,
      coalesce(
        s.completed_at,
        (select min((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' in ('selesai', 'lunas'))
      ) as selesai_at,
      case when s.picked_up then coalesce(
        s.picked_up_at,
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'edit' and h->>'note' = 'Barang diambil pelanggan'),
        s.updated_at
      ) end as ambil_at,
      case when s.status = 'batal' then coalesce(
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'batal'),
        s.updated_at
      ) end as batal_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
  )
  select 'masuk'::text, count(*) filter (where created_at >= p_from and created_at < p_to) from t
  union all
  select 'selesai', count(*) filter (where selesai_at >= p_from and selesai_at < p_to) from t
  union all
  select 'diambil', count(*) filter (where status <> 'batal' and ambil_at >= p_from and ambil_at < p_to) from t
  union all
  select 'dibatalkan', count(*) filter (where batal_at >= p_from and batal_at < p_to) from t
  union all
  select 'dikembalikan', count(*) filter (where status = 'batal' and ambil_at >= p_from and ambil_at < p_to) from t;
$$;
revoke all on function service_stage_counts(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function service_stage_counts(uuid, timestamptz, timestamptz, uuid) to authenticated;
