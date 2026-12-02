-- ============================================================
-- Uji migrasi 0116 (Laporan menurut tanggal Diambil; tiket per tahap menurut tanggal tahap; L-80) di
-- PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0116_report_pickup_basis.sql scripts/simulasi/uji-0116.sql
--
-- Tiket uji memakai tahun 2031 supaya tak bercampur dengan tiket seed (dibuat "sekarang"). Pemanggil:
-- Pemilik (1111). Contoh utama: HP Pak Budi biaya Rp450.000, diskon Rp25.000, modal Rp100.000, Selesai
-- 28 Nov, Diambil 3 Des: masuk Desember, bukan November. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0116 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

\i /tmp/0116_report_pickup_basis.sql

create function uji_nilai(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;
grant execute on function uji_nilai(text, text, text) to authenticated;

-- Tiket uji. p_cost = modal satu baris sparepart; p_hist = riwayat (jsonb).
create function uji_tiket(
  p_no text, p_status text, p_cat text, p_final numeric, p_disc numeric, p_cost numeric, p_dp numeric,
  p_created text, p_completed text, p_picked boolean, p_picked_at text, p_updated text, p_hist jsonb default '[]'::jsonb
) returns void language plpgsql as $$
begin
  insert into services (org_id, service_no, device, category, customer_name, status, final_cost, discount, down_payment,
                        spareparts, created_at, completed_at, picked_up, picked_up_at, history, updated_at)
  values (current_setting('uji.org')::uuid, p_no, 'Unit ' || p_no, p_cat, 'Uji', p_status::service_status, p_final, p_disc, p_dp,
          case when p_cost > 0 then jsonb_build_array(jsonb_build_object('name','Part','qty',1,'costPrice',p_cost,'kind','inventory','deducted',true)) else '[]'::jsonb end,
          p_created::timestamptz, p_completed::timestamptz, p_picked, p_picked_at::timestamptz, p_hist, p_updated::timestamptz);
end $$;

-- T1 Pak Budi: Selesai 28 Nov, Diambil 3 Des.
select uji_tiket('U16-01', 'selesai', 'HP', 450000, 25000, 100000, 0, '2031-11-25 10:00+07', '2031-11-28 15:00+07', true, '2031-12-03 11:00+07', '2031-12-03 11:00+07');
-- T2 Selesai 20 Nov, belum diambil.
select uji_tiket('U16-02', 'selesai', 'HP', 700000, 0, 200000, 0, '2031-11-15 10:00+07', '2031-11-20 15:00+07', false, null, '2031-11-20 15:00+07');
-- T3 Lunas, diambil 29 Nov (masuk November walau Selesai-nya 28 Okt).
select uji_tiket('U16-03', 'lunas', 'Laptop', 300000, 0, 50000, 0, '2031-10-20 10:00+07', '2031-10-28 15:00+07', true, '2031-11-29 09:00+07', '2031-11-29 09:00+07');
-- T4 Diambil tanpa picked_up_at: dari riwayat penanda ambil 5 Des (updated_at sengaja Januari: cadangan yang salah memindahkannya).
select uji_tiket('U16-04', 'selesai', 'Laptop', 500000, 0, 0, 0, '2031-11-30 10:00+07', '2031-12-01 10:00+07', true, null, '2032-01-09 09:00+07',
  jsonb_build_array(jsonb_build_object('at','2031-12-05T04:00:00Z','status','edit','note','Barang diambil pelanggan','internal',false)));
-- T5 Diambil tanpa picked_up_at dan tanpa riwayat: updated_at 6 Des.
select uji_tiket('U16-05', 'selesai', 'Laptop', 100000, 0, 0, 0, '2031-12-01 10:00+07', '2031-12-02 10:00+07', true, null, '2031-12-06 09:00+07');
-- T6 tanda ambil dibatalkan: picked_up false.
select uji_tiket('U16-06', 'selesai', 'HP', 999000, 0, 0, 0, '2031-11-02 10:00+07', '2031-11-04 10:00+07', false, '2031-11-10 10:00+07', '2031-11-11 10:00+07');
-- T7 Dibatalkan 10 Des dengan DP 100000 (refund 50000), unit dikembalikan 12 Des.
select uji_tiket('U16-07', 'batal', 'Printer', 0, 0, 0, 100000, '2031-12-02 10:00+07', null, true, '2031-12-12 10:00+07', '2031-12-12 10:00+07',
  jsonb_build_array(jsonb_build_object('at','2031-12-10T03:00:00Z','status','batal','note','Tidak jadi','internal',false,'refund',50000)));
insert into expenses (org_id, date, category, amount, description) values (current_setting('uji.org')::uuid, '2031-12-10', 'Refund', 50000, 'Refund DP servis U16-07');
-- T8 masuk 29 Okt, selesai 3 Nov, belum diambil.
select uji_tiket('U16-08', 'selesai', 'HP', 250000, 0, 0, 0, '2031-10-29 10:00+07', '2031-11-03 10:00+07', false, null, '2031-11-03 10:00+07');
-- T9 tiket terhapus diambil 4 Des: tak dihitung.
select uji_tiket('U16-09', 'selesai', 'HP', 800000, 0, 0, 0, '2031-11-20 10:00+07', '2031-11-21 10:00+07', true, '2031-12-04 10:00+07', '2031-12-04 10:00+07');
update services set deleted_at = now() where service_no = 'U16-09';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

-- ---------- category_profit menurut tanggal Diambil ----------
-- Desember: T1 (425000, laba 325000), T4 (500000), T5 (100000), T7 (DP ditahan 50000, 0 unit).
select uji_nilai('Desember: HP Pak Budi masuk (omzet 425.000 setelah diskon, laba 325.000)', $q$select (units || '|' || revenue::int || '|' || profit::int) from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where category = 'HP'$q$, '1|425000|325000');
select uji_nilai('Desember: Laptop = T4 + T5 (diambil lewat riwayat dan updated_at)', $q$select (units || '|' || revenue::int) from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where category = 'Laptop'$q$, '2|600000');
select uji_nilai('Desember: tiket batal memberi DP ditahan, tanpa menambah unit', $q$select (units || '|' || revenue::int || '|' || profit::int) from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where category = 'Printer'$q$, '0|50000|50000');
select uji_nilai('Desember: total unit 3 dan omzet 1.075.000', $q$select (sum(units) || '|' || sum(revenue)::int) from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$, '3|1075000');
-- November: hanya T3 (diambil 29 Nov). T1 TIDAK ada walau Selesai 28 Nov; T2 dan T8 belum diambil; T6 tanda ambil dibatalkan.
select uji_nilai('November: hanya tiket yang diambil di November (T3), HP Pak Budi tidak ada', $q$select (sum(units) || '|' || sum(revenue)::int || '|' || count(*)) from category_profit(current_setting('uji.org')::uuid, '2031-11-01+07', '2031-12-01+07')$q$, '1|300000|1');
select uji_nilai('November: tak ada kategori HP (T1 Selesai di Nov tapi Diambil di Des; T2, T6, T8 belum diambil)', $q$select count(*)::text from category_profit(current_setting('uji.org')::uuid, '2031-11-01+07', '2031-12-01+07') where category = 'HP'$q$, '0');
select uji_nilai('Oktober: tak ada apa pun (T3 Selesai 28 Okt tapi Diambil Nov)', $q$select count(*)::text from category_profit(current_setting('uji.org')::uuid, '2031-10-01+07', '2031-11-01+07')$q$, '0');
select uji_nilai('Batas hari: diambil 3 Des 11.00 WIB masuk 3 Des, bukan 2 atau 4', $q$select (select coalesce(sum(units),0) from category_profit(current_setting('uji.org')::uuid, '2031-12-03+07', '2031-12-04+07') where category = 'HP') || '|' || (select coalesce(sum(units),0) from category_profit(current_setting('uji.org')::uuid, '2031-12-02+07', '2031-12-03+07') where category = 'HP')$q$, '1|0');
select uji_nilai('Tiket terhapus tak dihitung', $q$select count(*)::text from category_profit(current_setting('uji.org')::uuid, '2031-12-04+07', '2031-12-05+07') where category = 'HP'$q$, '0');

-- ---------- tiket per tahap menurut tanggal tahap ----------
-- Oktober: masuk T3 (20 Okt) dan T8 (29 Okt) = 2; selesai T3 (28 Okt) = 1.
select uji_nilai('Oktober: masuk 2 (T3, T8), selesai 1 (T3)', $q$select string_agg(stage || '=' || n, ',' order by stage) from service_stage_counts(current_setting('uji.org')::uuid, '2031-10-01+07', '2031-11-01+07') where stage in ('masuk','selesai')$q$, 'masuk=2,selesai=1');
-- November: masuk T1 (25), T2 (15), T4 (30), T6 (2), T9 terhapus tak dihitung = 4 ; selesai T1(28), T2(20), T6(4), T8(3) = 4 ; diambil T3 (29 Nov) + T6? (picked_up false) = 1.
select uji_nilai('November: masuk 4, selesai 4, diambil 1', $q$select string_agg(stage || '=' || n, ',' order by stage) from service_stage_counts(current_setting('uji.org')::uuid, '2031-11-01+07', '2031-12-01+07') where stage in ('masuk','selesai','diambil')$q$, 'diambil=1,masuk=4,selesai=4');
select uji_nilai('Tiket masuk 29 Okt, selesai 3 Nov: Masuk di Oktober, Selesai di November (tak bergeser)', $q$select (select n from service_stage_counts(current_setting('uji.org')::uuid, '2031-10-29+07', '2031-10-30+07') where stage = 'masuk') || '|' || (select n from service_stage_counts(current_setting('uji.org')::uuid, '2031-11-03+07', '2031-11-04+07') where stage = 'selesai')$q$, '1|1');
-- Desember: masuk T5 (1 Des), T7 (2 Des) = 2 ; selesai T4 (1 Des), T5 (2 Des) = 2 ; diambil T1 (3), T4 (5), T5 (6) = 3 (T7 batal tak dihitung) ; dibatalkan T7 = 1 ; dikembalikan T7 = 1.
select uji_nilai('Desember: masuk 2, selesai 2, diambil 3, dibatalkan 1, dikembalikan 1', $q$select string_agg(stage || '=' || n, ',' order by stage) from service_stage_counts(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$, 'diambil=3,dibatalkan=1,dikembalikan=1,masuk=2,selesai=2');
select uji_nilai('Tiket batal yang dikembalikan tak dihitung Diambil', $q$select n::text from service_stage_counts(current_setting('uji.org')::uuid, '2031-12-12+07', '2031-12-13+07') where stage = 'diambil'$q$, '0');
select uji_nilai('Dikembalikan dihitung di tanggal diserahkan (12 Des), Dibatalkan di tanggal batal (10 Des)', $q$select (select n from service_stage_counts(current_setting('uji.org')::uuid, '2031-12-12+07', '2031-12-13+07') where stage = 'dikembalikan') || '|' || (select n from service_stage_counts(current_setting('uji.org')::uuid, '2031-12-10+07', '2031-12-11+07') where stage = 'dibatalkan')$q$, '1|1');
select uji_nilai('Selalu lima baris', $q$select count(*)::text from service_stage_counts(current_setting('uji.org')::uuid, '2040-01-01+07', '2040-02-01+07')$q$, '5');

-- ---------- hak akses: anon tak bisa memanggil ----------
reset role;
set local role anon;
do $$ begin
  begin perform * from service_stage_counts(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07'); assert false, 'anon memanggil service_stage_counts';
  exception when insufficient_privilege then raise notice 'ok  anon tak bisa memanggil service_stage_counts'; end;
end $$;

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin raise notice 'UJI 0116 LULUS'; end $$;
rollback;
