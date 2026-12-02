-- ============================================================
-- Uji migrasi 0113 (penanda link tracking terkirim, L-76) di PostgreSQL lokal. Satu transaksi
-- yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0113_service_link_sent.sql scripts/simulasi/uji-0113.sql
--
-- Identitas (dari satu-toko.sql): Admin Sari 2222, Teknisi Rizal 3333. Contoh: tiket baru Bu Rina
-- belum dikirimi link; Sari mengirim pesan Diterima lewat aplikasi. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0113 LULUS
-- ============================================================

begin;

-- Keadaan SEBELUM migrasi: tiket lama dari seed (NS-0001 dst.) belum punya kolomnya.
\i /tmp/0113_service_link_sent.sql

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



-- [hanya-saat-migrasi] pengisian data lama saat 0113 dipasang
select uji_hitung('Data lama dianggap sudah dikabari: tiket seed punya link_sent_at', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where service_no like 'NS-%' and link_sent_at is not null$q$, 3);
-- [/hanya-saat-migrasi]

set local role authenticated;

select uji_coba('Tiket baru dari klien (Sari)', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, history) values ('95000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U13-01', 'Laptop Bu Rina', 'Rina', 'diterima', jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_hitung('Tiket baru mulai tanpa penanda (belum dikirim)', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000001' and link_sent_at is null$q$, 1);
select uji_coba('Klien menyatakan sudah dikirim saat membuat tiket: diabaikan', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, history, link_sent_at) values ('95000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'U13-02', 'Laptop Bu Rina', 'Rina', 'diterima', jsonb_build_array(uji_h('diterima')), now())$q$, true);
select uji_hitung('Tiket itu tetap tanpa penanda', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000002' and link_sent_at is null$q$, 1);
select uji_coba('Tiket milik Rizal dibuat Admin', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, technician_id, technician_name, history) values ('95000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'U13-03', 'Laptop Bu Rina', 'Rina', 'diterima', 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('Teknisi Rizal mencatat pengiriman di tiketnya sendiri: ditolak', '33333333-3333-4333-8333-333333333333', $q$update services set link_sent_at = now() where id = '95000000-0000-4000-8000-000000000003'$q$, false, 'Hanya Admin atau Pemilik yang bisa mencatat pengiriman link.');
select uji_hitung('Tiket Rizal tetap belum dikirim', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000003' and link_sent_at is null$q$, 1);
select uji_coba('Admin mencatat pesan Diterima terkirim', '22222222-2222-4222-8222-222222222222', $q$update services set link_sent_at = now(), history = history || jsonb_build_array(uji_h('edit')) where id = '95000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Penanda terisi (waktu dari server, terbaru)', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000001' and link_sent_at is not null and link_sent_at > now() - interval '1 minute'$q$, 1);
select uji_coba('Klien memalsukan waktu (tahun 2000): waktu tetap dari server', '22222222-2222-4222-8222-222222222222', $q$update services set link_sent_at = '2000-01-01' where id = '95000000-0000-4000-8000-000000000002'$q$, true);
select uji_hitung('Waktunya waktu server, bukan 2000', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000002' and link_sent_at > now() - interval '1 minute'$q$, 1);
select uji_coba('Klien mengubah waktu yang sudah tercatat: tak berefek', '22222222-2222-4222-8222-222222222222', $q$update services set link_sent_at = '2001-01-01' where id = '95000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Waktu tetap yang pertama', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000001' and link_sent_at > now() - interval '1 minute'$q$, 1);
select uji_coba('Klien mengosongkan penanda: tak berefek (tak bisa kembali ke belum dikirim)', '22222222-2222-4222-8222-222222222222', $q$update services set link_sent_at = null where id = '95000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Penanda tetap ada', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '95000000-0000-4000-8000-000000000001' and link_sent_at is not null$q$, 1);

-- Menjalankan ulang migrasi tak boleh menandai tiket baru yang belum dikirimi link sebagai terkirim.
reset role;
select set_config('request.jwt.claims', '', true);
update services set link_sent_at = null where id = '95000000-0000-4000-8000-000000000001';
\i /tmp/0113_service_link_sent.sql
do $$ begin assert (select link_sent_at from services where id = '95000000-0000-4000-8000-000000000001') is null, 'migrasi ulang menandai tiket belum dikirim sebagai terkirim'; raise notice 'ok  migrasi dijalankan ulang: tiket baru yang belum dikirim tetap belum dikirim'; end $$;
do $$ begin update services set link_sent_at = null where id = '95000000-0000-4000-8000-000000000001'; raise notice 'ok  tanpa JWT: penanda bebas diubah (service_role, migrasi)'; end $$;

reset role;
do $$ begin raise notice 'UJI 0113 LULUS'; end $$;
rollback;
