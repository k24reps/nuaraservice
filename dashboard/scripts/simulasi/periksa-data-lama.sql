-- Pemeriksaan hasil data-lama.sql pada basis uji (dipanggil jalankan-data-lama.sh, tidak lewat jalankan-akhir.sh).
-- Menuntut tabel _uji_sebelum_* (salinan keadaan SEBELUM skrip diterapkan). Setiap pemeriksaan mencetak
-- "NOTICE:  ok <nama>"; yang gagal menghentikan psql dengan galat "GAGAL: <nama>".
\set ON_ERROR_STOP on

create function pg_temp.cek(p_nama text, p_ok boolean) returns void language plpgsql as $$
begin
  if coalesce(p_ok, false) then raise notice 'ok %', p_nama; else raise exception 'GAGAL: %', p_nama; end if;
end $$;

create function pg_temp.tiket(p_no text) returns services language sql as $$
  select * from services where service_no = p_no $$;
create function pg_temp.sebelum(p_no text) returns jsonb language sql as $$
  select to_jsonb(s) - 'updated_at' from _uji_sebelum_services s where service_no = p_no $$;
create function pg_temp.sekarang(p_no text) returns jsonb language sql as $$
  select to_jsonb(s) - 'updated_at' from services s where service_no = p_no $$;

-- Terisi
select pg_temp.cek('1001 merek yang diisi di aplikasi sesudah Backup TIDAK ditimpa', (pg_temp.tiket('NS-1001')).brand = 'Lenovo');
select pg_temp.cek('1001 dua jenis kerusakan', (pg_temp.tiket('NS-1001')).damage_types = '["Keyboard rusak","Baterai drop"]'::jsonb);
select pg_temp.cek('1001 jenis part Keyboard', (pg_temp.tiket('NS-1001')).spareparts -> 0 ->> 'partType' = 'Keyboard');
select pg_temp.cek('1002 merek Samsung', (pg_temp.tiket('NS-1002')).brand = 'Samsung');
select pg_temp.cek('1002 jenis LCD', (pg_temp.tiket('NS-1002')).damage_types = '["LCD/touchscreen pecah atau blank"]'::jsonb);
select pg_temp.cek('1002 jenis part yang diisi di aplikasi sesudah Backup TIDAK ditimpa', (pg_temp.tiket('NS-1002')).spareparts -> 1 ->> 'partType' = 'Layar');
select pg_temp.cek('1002 baris stok (urutan 1) tanpa partType', not ((pg_temp.tiket('NS-1002')).spareparts -> 0 ? 'partType'));
select pg_temp.cek('1003 "HP" = handphone, merek Samsung', (pg_temp.tiket('NS-1003')).brand = 'Samsung');
select pg_temp.cek('1003 jenis Port charger', (pg_temp.tiket('NS-1003')).damage_types = '["Port charger tidak masuk"]'::jsonb);
select pg_temp.cek('1003 nama part dengan apostrof dan kutip utuh',
  (pg_temp.tiket('NS-1003')).spareparts -> 0 ->> 'name' = 'Port charger J2 Pak Dodi''s "ori"'
  and (pg_temp.tiket('NS-1003')).spareparts -> 0 ->> 'partType' = 'Port charger');
select pg_temp.cek('1004 merek isian Pemilik mengikuti ejaan Asus', (pg_temp.tiket('NS-1004')).brand = 'Asus');
select pg_temp.cek('1004 jenis kerusakan ragu tetap kosong', (pg_temp.tiket('NS-1004')).damage_types = '[]'::jsonb);
select pg_temp.cek('1005 merek LG dan jenis TV mati total',
  (pg_temp.tiket('NS-1005')).brand = 'LG' and (pg_temp.tiket('NS-1005')).damage_types = '["TV mati total"]'::jsonb);
select pg_temp.cek('1006 merek Epson, jenis tetap kosong',
  (pg_temp.tiket('NS-1006')).brand = 'Epson' and (pg_temp.tiket('NS-1006')).damage_types = '[]'::jsonb);
select pg_temp.cek('1007 merek Canon dan jenis chip kustom',
  (pg_temp.tiket('NS-1007')).brand = 'Canon' and (pg_temp.tiket('NS-1007')).damage_types = '["Tinta tidak keluar"]'::jsonb);
select pg_temp.cek('1014 part Port charger otomatis', (pg_temp.tiket('NS-1014')).spareparts -> 0 ->> 'partType' = 'Port charger');
select pg_temp.cek('1014 part ragu diisi Pemilik', (pg_temp.tiket('NS-1014')).spareparts -> 1 ->> 'partType' = 'Jasa luar');

-- Catatan alasan Rp 0
select pg_temp.cek('1016 satu catatan baru, entri lama utuh',
  jsonb_array_length((pg_temp.tiket('NS-1016')).history) = 1);
select pg_temp.cek('1016 catatan internal berisi alasan lama',
  (pg_temp.tiket('NS-1016')).history -> 0 ->> 'note' = 'Biaya final Rp 0: alasan tidak tercatat (data lama)'
  and (pg_temp.tiket('NS-1016')).history -> 0 ->> 'reason' = 'alasan tidak tercatat (data lama)'
  and ((pg_temp.tiket('NS-1016')).history -> 0 ->> 'internal')::boolean
  and (pg_temp.tiket('NS-1016')).history -> 0 ->> 'status' = 'edit'
  and (pg_temp.tiket('NS-1016')).history -> 0 ->> 'byName' = 'Penyesuaian data lama');
select pg_temp.cek('1009 alasan yang ditulis di aplikasi sesudah Backup: tanpa catatan ganda',
  jsonb_array_length((pg_temp.tiket('NS-1009')).history) = 2
  and (pg_temp.tiket('NS-1009')).history -> 1 ->> 'reason' = 'servis gratis dari aplikasi'
  and (pg_temp.tiket('NS-1009')).brand = 'Lenovo');

-- Tidak boleh tersentuh: tiket yang sudah lengkap dan tiket yang tak masuk usulan sama sekali.
select pg_temp.cek('1008 (sudah lengkap) utuh', pg_temp.sekarang('NS-1008') = pg_temp.sebelum('NS-1008'));
select pg_temp.cek('1015 (dihapus-lunak) utuh', pg_temp.sekarang('NS-1015') = pg_temp.sebelum('NS-1015'));

-- Lunas/Selesai Rp 0 yang tidak boleh diberi catatan: merek boleh terisi (itu urusan merek), tetapi biaya,
-- status, dan riwayatnya persis seperti semula.
select pg_temp.cek('1010 (klaim garansi): hanya merek terisi, riwayat utuh',
  (pg_temp.tiket('NS-1010')).brand = 'Lenovo'
  and pg_temp.sekarang('NS-1010') - 'brand' - 'damage_types' = pg_temp.sebelum('NS-1010') - 'brand' - 'damage_types');
select pg_temp.cek('1011 (sudah punya alasan): hanya merek terisi, riwayat utuh',
  (pg_temp.tiket('NS-1011')).brand = 'Acer'
  and pg_temp.sekarang('NS-1011') - 'brand' - 'damage_types' = pg_temp.sebelum('NS-1011') - 'brand' - 'damage_types');
select pg_temp.cek('1012 (Selesai Rp 0): hanya merek terisi, riwayat utuh',
  (pg_temp.tiket('NS-1012')).brand = 'Dell'
  and pg_temp.sekarang('NS-1012') - 'brand' - 'damage_types' = pg_temp.sebelum('NS-1012') - 'brand' - 'damage_types');
select pg_temp.cek('1013 (dikeluarkan Pemilik dari daftar Rp 0): tanpa catatan, riwayat utuh',
  (pg_temp.tiket('NS-1013')).brand = 'Axioo'
  and pg_temp.sekarang('NS-1013') - 'brand' - 'damage_types' = pg_temp.sebelum('NS-1013') - 'brand' - 'damage_types');
select pg_temp.cek('hanya satu tiket diberi catatan alasan lama',
  (select count(*) from services s, jsonb_array_elements(s.history) h where h->>'byName' = 'Penyesuaian data lama') = 1);

-- Kolom lain di semua tiket tidak berubah (hanya brand, damage_types, spareparts, history yang boleh).
select pg_temp.cek('kolom lain semua tiket sama',
  (select count(*) from services s join _uji_sebelum_services b using (id)
    where (to_jsonb(s) - 'brand' - 'damage_types' - 'spareparts' - 'history' - 'updated_at')
          is distinct from (to_jsonb(b) - 'brand' - 'damage_types' - 'spareparts' - 'history' - 'updated_at')) = 0
  and (select count(*) from services) = (select count(*) from _uji_sebelum_services));
select pg_temp.cek('suku cadang sama selain partType',
  (select count(*) from services s join _uji_sebelum_services b using (id)
    where (select coalesce(jsonb_agg(e - 'partType' order by o), '[]') from jsonb_array_elements(s.spareparts) with ordinality t(e, o))
          is distinct from (select coalesce(jsonb_agg(e - 'partType' order by o), '[]') from jsonb_array_elements(b.spareparts) with ordinality t(e, o))) = 0);

-- Uang dan stok
select pg_temp.cek('barang (modal, harga, stok, stok minimum) utuh',
  (select count(*) from inventory_items i join _uji_sebelum_inventory b using (id) where to_jsonb(i) - 'updated_at' is distinct from to_jsonb(b) - 'updated_at') = 0
  and (select count(*) from inventory_items) = (select count(*) from _uji_sebelum_inventory));
select pg_temp.cek('pengeluaran utuh',
  (select count(*) from expenses i join _uji_sebelum_expenses b using (id) where to_jsonb(i) - 'updated_at' is distinct from to_jsonb(b) - 'updated_at') = 0
  and (select count(*) from expenses) = (select count(*) from _uji_sebelum_expenses));
select pg_temp.cek('saldo akun kas utuh',
  (select count(*) from wallets i join _uji_sebelum_wallets b using (id) where to_jsonb(i) - 'updated_at' is distinct from to_jsonb(b) - 'updated_at') = 0);

do $$ begin raise notice 'UJI DATA-LAMA LULUS'; end $$;
