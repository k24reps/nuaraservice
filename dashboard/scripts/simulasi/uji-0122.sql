-- ============================================================
-- Uji migrasi 0122 (merek dan jenis kerusakan saat unit diterima, L-99) di PostgreSQL lokal.
-- Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0122_service_brand_damage_types.sql scripts/simulasi/uji-0122.sql
--
-- Contoh: tiket lama NS-0001 (HP Samsung A54, milik Rizal) tidak punya merek. Sesudah migrasi merek-nya
-- '' dan jenis kerusakannya [], tanpa satu kolom lama pun berubah. Tiket baru boleh membawa merek
-- "Samsung" dan jenis ["LCD/touchscreen pecah atau blank"]. Cadangan yang dibuat SEBELUM migrasi (tanpa
-- kunci brand dan damage_types) harus tetap bisa dipulihkan. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0122 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Keadaan SEBELUM migrasi: semua tiket lama dari satu-toko.sql, dibekukan untuk perbandingan.
create temp table sebelum as select id, to_jsonb(s) as isi from services s;
select count(*) as jumlah_sebelum from services \gset

\i /tmp/0122_service_brand_damage_types.sql

create function uji_coba(p_nama text, p_uid text, p_sql text, p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
declare
  v_ok boolean := true;
  v_msg text := '';
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  begin
    execute p_sql;
  exception when others then
    v_ok := false;
    v_msg := sqlerrm;
  end;
  assert v_ok = p_ok, format('%s: harapan %s, hasil %s (%s)', p_nama, p_ok, v_ok, v_msg);
  if p_pesan is not null then
    assert v_msg like '%' || p_pesan || '%', format('%s: pesan "%s" tidak memuat "%s"', p_nama, v_msg, p_pesan);
  end if;
  raise notice 'ok  %', p_nama;
end $$;

-- Membaca keadaan database tanpa RLS (definer, tanpa JWT), untuk memeriksa hasil tulisan.
create function uji_db(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql security definer as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '', true);
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- ---------- A. data lama utuh ----------
-- [hanya-saat-migrasi] tiket lama dibuat sebelum migrasi; di keadaan akhir kolomnya sudah ada sejak tiket dibuat
select uji_db('Tiket lama: merek kosong',
  $q$select count(*)::text from services where brand <> ''$q$, '0');
select uji_db('Tiket lama: jenis kerusakan []',
  $q$select count(*)::text from services where damage_types <> '[]'::jsonb$q$, '0');
select uji_db('Semua kolom lama identik dengan sebelum migrasi',
  $q$select count(*)::text from services s join sebelum b using (id)
      where to_jsonb(s) - 'brand' - 'damage_types' is distinct from b.isi$q$, '0');
select uji_db('Jumlah tiket sama',
  $q$select count(*)::text from services$q$, :'jumlah_sebelum');
-- [/hanya-saat-migrasi]

-- ---------- B. tulis dan baca ----------
insert into services (id, org_id, service_no, device, customer_name, status, brand, damage_types)
values ('d4000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U22-01', 'Samsung Galaxy A52', 'Bu Rina',
        'diterima', 'Samsung', '["LCD/touchscreen pecah atau blank","Baterai boros atau kembung"]');
select uji_db('Merek tersimpan',
  $q$select brand from services where service_no = 'U22-01'$q$, 'Samsung');
select uji_db('Jenis kerusakan tersimpan dengan urutannya',
  $q$select (damage_types ->> 0) || '|' || (damage_types ->> 1) from services where service_no = 'U22-01'$q$,
  'LCD/touchscreen pecah atau blank|Baterai boros atau kembung');
select uji_db('Tiket tanpa merek mendapat nilai awal',
  $q$select count(*)::text from (select 1 from services where service_no = 'NS-0001' and brand = '' and damage_types = '[]'::jsonb) x$q$, '1');

-- ---------- C. batas ----------
select uji_coba('Merek lebih dari 60 huruf ditolak', null,
  $q$insert into services (id, org_id, service_no, device, customer_name, status, brand)
     values (gen_random_uuid(), current_setting('uji.org')::uuid, 'U22-02', 'x', 'x', 'diterima', repeat('a', 61))$q$,
  false, 'services_brand_len');
select uji_coba('Merek 60 huruf boleh', null,
  $q$insert into services (id, org_id, service_no, device, customer_name, status, brand)
     values (gen_random_uuid(), current_setting('uji.org')::uuid, 'U22-03', 'x', 'x', 'diterima', repeat('a', 60))$q$,
  true);
select uji_coba('Jenis kerusakan yang bukan array ditolak', null,
  $q$insert into services (id, org_id, service_no, device, customer_name, status, damage_types)
     values (gen_random_uuid(), current_setting('uji.org')::uuid, 'U22-04', 'x', 'x', 'diterima', '{"a":1}')$q$,
  false, 'services_damage_types_shape');
select uji_coba('Lebih dari 12 jenis kerusakan ditolak', null,
  $q$insert into services (id, org_id, service_no, device, customer_name, status, damage_types)
     values (gen_random_uuid(), current_setting('uji.org')::uuid, 'U22-05', 'x', 'x', 'diterima',
             (select jsonb_agg('j' || i) from generate_series(1, 13) i))$q$,
  false, 'services_damage_types_shape');
select uji_coba('12 jenis kerusakan boleh', null,
  $q$insert into services (id, org_id, service_no, device, customer_name, status, damage_types)
     values (gen_random_uuid(), current_setting('uji.org')::uuid, 'U22-06', 'x', 'x', 'diterima',
             (select jsonb_agg('j' || i) from generate_series(1, 12) i))$q$,
  true);

-- ---------- D. teknisi mengubah tiketnya sendiri ----------
-- Rizal memegang NS-0001; ia boleh mengubah merek dan jenis kerusakan seperti kolom form lain.
select uji_coba('Teknisi mengubah merek tiketnya sendiri', '33333333-3333-4333-8333-333333333333',
  $q$update services set brand = 'Samsung', damage_types = '["Port charger tidak masuk"]' where service_no = 'NS-0001'$q$, true);
select uji_db('...merek dan jenis tercatat',
  $q$select brand || '|' || (damage_types ->> 0) from services where service_no = 'NS-0001'$q$,
  'Samsung|Port charger tidak masuk');
select uji_coba('Teknisi lain tetap tak bisa mengubah tiket itu', '44444444-4444-4444-8444-444444444444',
  $q$update services set brand = 'Xiaomi' where service_no = 'NS-0001'$q$, false);

-- ---------- E. pulihkan cadangan ----------
reset role;
-- Cadangan SEBELUM 0122: tiap tiket tanpa kunci brand dan damage_types.
select jsonb_build_object(
  'customers', (select jsonb_agg(to_jsonb(c)) from customers c),
  'services', (select jsonb_agg(to_jsonb(s) - 'brand' - 'damage_types' || jsonb_build_object('customer_phone', coalesce(sc.phone, '')))
                 from services s left join service_contacts sc on sc.service_id = s.id)
) as uji_payload_lama \gset
select count(*) as jumlah_cadangan from services \gset
set local role authenticated;
select uji_coba('Pemilik memulihkan cadangan lama (tanpa merek dan jenis kerusakan)', '11111111-1111-4111-8111-111111111111',
  format('select restore_org_data(%L::uuid, %L::jsonb)', current_setting('uji.org'), :'uji_payload_lama'), true);
select uji_db('...semua tiket pulih',
  $q$select count(*)::text from services$q$, :'jumlah_cadangan');
select uji_db('...merek kembali ke nilai awal',
  $q$select count(*)::text from services where brand is null or brand <> ''$q$, '0');
select uji_db('...jenis kerusakan kembali ke []',
  $q$select count(*)::text from services where damage_types is null or damage_types <> '[]'::jsonb$q$, '0');

-- Cadangan SESUDAH 0122: merek dan jenis kerusakan ikut pulih apa adanya.
reset role;
update services set brand = 'Samsung', damage_types = '["LCD/touchscreen pecah atau blank","Port charger tidak masuk"]'
 where service_no = 'NS-0002';
select jsonb_build_object(
  'customers', (select jsonb_agg(to_jsonb(c)) from customers c),
  'services', (select jsonb_agg(to_jsonb(s) || jsonb_build_object('customer_phone', coalesce(sc.phone, '')))
                 from services s left join service_contacts sc on sc.service_id = s.id)
) as uji_payload_baru \gset
set local role authenticated;
select uji_coba('Pemilik memulihkan cadangan baru', '11111111-1111-4111-8111-111111111111',
  format('select restore_org_data(%L::uuid, %L::jsonb)', current_setting('uji.org'), :'uji_payload_baru'), true);
select uji_db('...merek dan jenis kerusakan NS-0002 ikut pulih',
  $q$select brand || '|' || jsonb_array_length(damage_types) from services where service_no = 'NS-0002'$q$, 'Samsung|2');

reset role;
do $$ begin raise notice 'UJI 0122 LULUS'; end $$;
rollback;
