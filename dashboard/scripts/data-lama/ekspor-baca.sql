-- Ekspor BACA-SAJA untuk alat data lama (L-104): menulis JSON ke folder tempat psql dijalankan.
--   mkdir -p ~/data-lama/tabel && cd ~/data-lama/tabel
--   psql "$DATABASE_URL" -q -f /jalur/ke/dashboard/scripts/data-lama/ekspor-baca.sql
-- Hanya SELECT di dalam transaksi read only: tidak ada yang bisa ditulis, dan kolom nama pelanggan, nomor WA,
-- serta sandi atau pola unit tidak diambil. Dari riwayat hanya catatan alasan Rp 0 yang dibawa.
-- Tanpa psql: ambil kolom yang sama lewat REST (select=...) dan simpan dengan nama berkas yang sama.
\set ON_ERROR_STOP on
\pset pager off
\pset tuples_only on
\pset format unaligned

begin transaction isolation level repeatable read read only;

\o services.json
select coalesce(jsonb_agg(to_jsonb(t) order by t.service_no), '[]'::jsonb)
from (
  select s.id, s.service_no, s.created_at, s.deleted_at, s.category, s.device, s.complaint, s.brand,
         s.damage_types, s.status, s.final_cost, s.warranty_claim_of, s.spareparts,
         (select coalesce(jsonb_agg(jsonb_build_object('note', e->>'note')), '[]'::jsonb)
            from jsonb_array_elements(s.history) e
           where lower(btrim(coalesce(e->>'note', ''))) like 'biaya final rp 0:%') as history
  from services s
) t;

\o inventory_items.json
select coalesce(jsonb_agg(to_jsonb(t) order by t.sku, t.name), '[]'::jsonb)
from (
  select i.id, i.name, i.category, i.sku, i.stock, i.min_stock, i.cost_price, i.sell_price, i.deleted_at
  from inventory_items i
) t;

\o organizations.json
select coalesce(jsonb_agg(jsonb_build_object('settings', o.settings)), '[]'::jsonb) from organizations o;

\o meta.json
select jsonb_build_object(
  'diekspor', now(),
  'jumlah', jsonb_build_object(
    'services', (select count(*) from services),
    'inventory_items', (select count(*) from inventory_items)));

\o
commit;
