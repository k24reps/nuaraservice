-- 0109 — Hitungan "belum dikembalikan" terpisah di service_summary (Nuara L-73).
--
-- Keputusan Pemilik P18.4 dan P22.2 (PRD F-02.10, AFD F-02, S-03, S-04):
--   - Tiket Dibatalkan yang unitnya belum diserahkan memakai nama Dikembalikan,
--     dengan kartu Beranda sendiri. `awaiting_pickup` kini hanya Selesai atau
--     Lunas yang belum diambil; `cancelled_unreturned` = Batal yang belum diambil.
--   - Hanya hitungan. Tidak ada kolom, data, atau uang yang berubah: tanda
--     keluarnya unit tetap `picked_up`.
--
-- Fungsi baca-saja (security invoker), jadi RLS tetap berlaku. Idempoten.

create or replace function service_summary(
  p_org_id uuid,
  p_outlet_id uuid,
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with scoped as (
    -- Sama dengan daftar di aplikasi: cabang aktif + baris tanpa cabang.
    select * from services
    where org_id = p_org_id
      and deleted_at is null
      and (p_outlet_id is null or outlet_id = p_outlet_id or outlet_id is null)
  ),
  done as (
    select
      coalesce(s.technician_id::text, s.technician_name) as tech_key,
      s.technician_name,
      s.status,
      coalesce(s.final_cost, 0) as final_cost,
      -- Selesai dikerjakan = entri riwayat Selesai/Lunas pertama.
      coalesce(
        (select min((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' in ('selesai', 'lunas')),
        s.updated_at
      ) as done_at
    from scoped s
    where s.status in ('selesai', 'lunas')
      and s.warranty_claim_of is null
      and coalesce(s.technician_name, '') <> ''
      -- Riwayat hanya bertambah lewat update, jadi tiket yang tak berubah sejak
      -- sebelum rentang pasti selesai sebelum rentang — tak perlu dibuka riwayatnya.
      and s.updated_at >= p_from
  ),
  board as (
    select
      tech_key,
      (array_agg(technician_name order by done_at desc))[1] as name,
      count(*) as completed,
      coalesce(sum(final_cost) filter (where status = 'lunas'), 0) as revenue
    from done
    where done_at >= p_from and done_at < p_to
    group by tech_key
    order by completed desc, revenue desc
    limit 5
  )
  select jsonb_build_object(
    'total', count(*),
    'unfinished', count(*) filter (where status not in ('selesai', 'lunas', 'batal')),
    'in_process', count(*) filter (where status not in ('selesai', 'lunas', 'batal', 'diterima')),
    'confirmation', count(*) filter (where status = 'konfirmasi'),
    -- Selesai atau Lunas yang belum diambil. Tiket Batal dihitung terpisah (0109).
    'awaiting_pickup', count(*) filter (
      where not coalesce(picked_up, false) and status in ('selesai', 'lunas')
    ),
    -- Dibatalkan, unit belum dikembalikan ke pelanggan.
    'cancelled_unreturned', count(*) filter (
      where not coalesce(picked_up, false) and status = 'batal'
    ),
    'done', count(*) filter (where status in ('selesai', 'lunas')),
    'lunas_value', coalesce(sum(final_cost) filter (where status = 'lunas'), 0),
    'units_in', count(*) filter (where created_at >= p_from and created_at < p_to),
    'leaderboard', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object('key', tech_key, 'name', name, 'completed', completed, 'revenue', revenue)
          order by completed desc, revenue desc
        ),
        '[]'::jsonb
      )
      from board
    )
  )
  from scoped
  where not coalesce(archived, false);
$$;

grant execute on function service_summary(uuid, uuid, timestamptz, timestamptz) to authenticated;
