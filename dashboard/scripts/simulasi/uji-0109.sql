-- ============================================================
-- Uji migrasi 0109 (hitungan "belum dikembalikan" di service_summary, L-73)
-- di PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0109_cancelled_unreturned_count.sql scripts/simulasi/uji-0109.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal
-- 3333. Tiket seed berstatus Pengerjaan, jadi tidak ikut kedua hitungan. Baris
-- terakhir yang diharapkan:
--   NOTICE:  UJI 0109 LULUS
-- ============================================================

begin;

\i /tmp/0109_cancelled_unreturned_count.sql

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Membaca satu kunci hasil service_summary sebagai satu identitas.
create function uji_ringkas(p_nama text, p_uid text, p_kunci text, p_harapan bigint)
returns void language plpgsql as $$
declare
  v_n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  select (service_summary(current_setting('uji.org')::uuid, null, now() - interval '1 day', now() + interval '1 day') ->> p_kunci)::bigint
    into v_n;
  assert v_n = p_harapan, format('%s: %s harapan %s, hasil %s', p_nama, p_kunci, p_harapan, v_n);
  raise notice 'ok  %', p_nama;
end $$;
grant execute on function uji_ringkas(text, text, text, bigint) to authenticated;

-- Tiket uji disiapkan tanpa JWT (service_role): penjaga klien tidak berlaku.
select set_config('request.jwt.claims', '', true);
insert into services (id, org_id, service_no, device, customer_name, status, picked_up, archived, history)
select t.id::uuid, current_setting('uji.org')::uuid, t.no, 'HP Uji', 'Pelanggan Uji', t.status::service_status, t.picked, t.arsip, '[]'::jsonb
from (values
  ('90000000-0000-4000-8000-000000000001', 'U9-01', 'selesai', false, false),
  ('90000000-0000-4000-8000-000000000002', 'U9-02', 'lunas',   false, false),
  ('90000000-0000-4000-8000-000000000003', 'U9-03', 'lunas',   true,  false),
  ('90000000-0000-4000-8000-000000000004', 'U9-04', 'batal',   false, false),
  ('90000000-0000-4000-8000-000000000005', 'U9-05', 'batal',   false, false),
  ('90000000-0000-4000-8000-000000000006', 'U9-06', 'batal',   true,  false),
  ('90000000-0000-4000-8000-000000000007', 'U9-07', 'batal',   false, true),
  ('90000000-0000-4000-8000-000000000008', 'U9-08', 'pengerjaan', false, false)
) as t(id, no, status, picked, arsip);

set local role authenticated;

select uji_ringkas('Pemilik: menunggu diambil hanya Selesai dan Lunas', '11111111-1111-4111-8111-111111111111', 'awaiting_pickup', 2);
select uji_ringkas('Pemilik: belum dikembalikan hanya Batal yang belum diambil (arsip dan sudah diambil tak dihitung)', '11111111-1111-4111-8111-111111111111', 'cancelled_unreturned', 2);
select uji_ringkas('Admin: hitungan sama', '22222222-2222-4222-8222-222222222222', 'cancelled_unreturned', 2);
select uji_ringkas('Teknisi Rizal: hitungan sama (hitungan tiket, bukan data pribadi)', '33333333-3333-4333-8333-333333333333', 'cancelled_unreturned', 2);
select uji_ringkas('Hitungan lama tetap: Selesai atau Lunas', '22222222-2222-4222-8222-222222222222', 'done', 3);
select uji_ringkas('Hitungan lama tetap: belum selesai', '22222222-2222-4222-8222-222222222222', 'unfinished', 4);

-- Tiket Batal ditandai dikembalikan oleh Admin (tanda `picked_up`, seperti aplikasi).
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-4222-8222-222222222222', 'role', 'authenticated')::text, true);
update services set picked_up = true where id = '90000000-0000-4000-8000-000000000004';
select uji_ringkas('Sesudah dikembalikan: belum dikembalikan berkurang satu', '22222222-2222-4222-8222-222222222222', 'cancelled_unreturned', 1);
select uji_ringkas('Sesudah dikembalikan: menunggu diambil tidak berubah', '22222222-2222-4222-8222-222222222222', 'awaiting_pickup', 2);

-- Tanda dibatalkan: tiket kembali dihitung.
update services set picked_up = false where id = '90000000-0000-4000-8000-000000000004';
select uji_ringkas('Tanda dibatalkan: belum dikembalikan kembali 2', '22222222-2222-4222-8222-222222222222', 'cancelled_unreturned', 2);

do $$ begin raise notice 'UJI 0109 LULUS'; end $$;
rollback;
