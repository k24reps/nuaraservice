-- ============================================================
-- Uji migrasi 0112 (penanda form tiket baru, L-75) di PostgreSQL lokal. Satu
-- transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0112_service_client_key.sql scripts/simulasi/uji-0112.sql
--
-- Identitas (dari satu-toko.sql): Admin Sari 2222. Contoh: Admin Sari menekan Simpan dua kali
-- dengan penanda form yang sama (koneksi putus lalu Coba lagi). Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0112 LULUS
-- ============================================================

begin;

\i /tmp/0112_service_client_key.sql

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Menjalankan satu pernyataan sebagai satu identitas; mencocokkan lolos/ditolak
-- dan, bila ditolak, potongan pesannya.
create function uji_coba(p_nama text, p_uid text, p_sql text, p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
declare
  v_ok boolean := true;
  v_msg text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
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

-- Menghitung baris yang terlihat identitas itu.
create function uji_hitung(p_nama text, p_uid text, p_sql text, p_harapan bigint)
returns void language plpgsql as $$
declare
  v_n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute p_sql into v_n;
  assert v_n = p_harapan, format('%s: harapan %s, hasil %s', p_nama, p_harapan, v_n);
  raise notice 'ok  %', p_nama;
end $$;

grant execute on function uji_coba(text, text, text, boolean, text) to authenticated;
grant execute on function uji_hitung(text, text, text, bigint) to authenticated;


-- Entri riwayat seperti yang ditulis aplikasi (alasan hanya pada entri mundur).
create function uji_h(p_status text, p_reason text default null)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'at', now(), 'status', p_status, 'by', '', 'byName', 'Uji',
    'note', coalesce(p_reason, '-'), 'internal', p_reason is not null, 'reason', p_reason))
$$;



set local role authenticated;

select uji_coba('Simpan pertama dengan penanda form: diterima', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, client_key, history) values ('94000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U12-01', 'Laptop Bu Rina', 'Rina', 'diterima', 'form-0001-abcdef', jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('Simpan ulang dengan penanda yang sama (id baru): ditolak server', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, client_key, history) values ('94000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'U12-02', 'Laptop Bu Rina', 'Rina', 'diterima', 'form-0001-abcdef', jsonb_build_array(uji_h('diterima')))$q$, false, 'uq_services_client_key');
select uji_hitung('Hanya satu tiket untuk penanda itu', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where client_key = 'form-0001-abcdef'$q$, 1);
select uji_hitung('Tiket kedua tidak terbentuk (nomor U12-02 tak ada)', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where service_no = 'U12-02'$q$, 0);
select uji_coba('Form lain (penanda lain): diterima', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, client_key, history) values ('94000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'U12-03', 'Laptop Bu Rina', 'Rina', 'diterima', 'form-0002-abcdef', jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('Tiket tanpa penanda (tiket lama, klaim, impor): diterima', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, client_key, history) values ('94000000-0000-4000-8000-000000000004', current_setting('uji.org')::uuid, 'U12-04', 'Laptop Bu Rina', 'Rina', 'diterima', null, jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('Tiket tanpa penanda lain lagi: tak saling bentrok', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, client_key, history) values ('94000000-0000-4000-8000-000000000005', current_setting('uji.org')::uuid, 'U12-05', 'Laptop Bu Rina', 'Rina', 'diterima', null, jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('Penanda terlalu pendek (< 8 karakter): ditolak', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, client_key, history) values ('94000000-0000-4000-8000-000000000006', current_setting('uji.org')::uuid, 'U12-06', 'Laptop Bu Rina', 'Rina', 'diterima', 'pendek', jsonb_build_array(uji_h('diterima')))$q$, false, 'services_client_key_len');
select uji_coba('Klien mengubah penanda tiket yang sudah ada: tak berefek', '22222222-2222-4222-8222-222222222222', $q$update services set client_key = 'form-9999-abcdef' where id = '94000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Penanda lama tetap', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '94000000-0000-4000-8000-000000000001' and client_key = 'form-0001-abcdef'$q$, 1);
select uji_coba('Klien mengosongkan penanda: tak berefek (retry tetap aman)', '22222222-2222-4222-8222-222222222222', $q$update services set client_key = null where id = '94000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Penanda tetap ada sesudah dikosongkan klien', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '94000000-0000-4000-8000-000000000001' and client_key is not null$q$, 1);
select uji_coba('Klien mengisi penanda pada tiket lama tanpa penanda: tak berefek', '22222222-2222-4222-8222-222222222222', $q$update services set client_key = 'form-8888-abcdef' where id = '94000000-0000-4000-8000-000000000004'$q$, true);
select uji_hitung('Tiket lama tetap tanpa penanda', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '94000000-0000-4000-8000-000000000004' and client_key is null$q$, 1);

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin update services set client_key = 'form-7777-abcdef' where id = '94000000-0000-4000-8000-000000000004'; raise notice 'ok  tanpa JWT: penanda bebas diubah (service_role, migrasi)'; end $$;

reset role;
do $$ begin raise notice 'UJI 0112 LULUS'; end $$;
rollback;
