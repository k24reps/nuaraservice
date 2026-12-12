-- ============================================================
-- Uji migrasi 0119 (arsipkan cabang; L-84) di PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0119_outlet_archive.sql scripts/simulasi/uji-0119.sql
--
-- Pemanggil: Pemilik (1111) dan Admin (2222). Contoh utama: Cabang B berisi satu tiket Pengerjaan dan
-- satu akun kas bersaldo Rp50.000 ditolak diarsipkan; setelah tiket Lunas dan saldo Rp0 baru lolos.
-- Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0119 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

\i /tmp/0119_outlet_archive.sql

create function uji_nilai(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

create function uji_coba(p_nama text, p_sql text, p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
declare v_ok boolean := true; v_msg text := '';
begin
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
grant execute on function uji_nilai(text, text, text) to authenticated;
grant execute on function uji_coba(text, text, boolean, text) to authenticated;

-- Dua cabang: Utama (primary) dan Cabang B. Cabang B punya tiket Pengerjaan dan akun kas Rp50.000.
insert into outlets (id, org_id, name, is_primary) values
  ('0a000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Utama', true),
  ('0a000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'Cabang B', false);
insert into services (id, org_id, service_no, device, customer_name, status, outlet_id)
values ('d9000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'B-01', 'HP A54', 'Bu Rina', 'pengerjaan', '0a000000-0000-4000-8000-000000000002');
insert into wallets (id, org_id, name, balance, outlet_id)
values ('b9000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Kas B', 50000, '0a000000-0000-4000-8000-000000000002');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

-- ---------- aturan pengarsipan ----------
select uji_coba('Cabang utama tidak bisa diarsipkan', $q$select set_outlet_archived('0a000000-0000-4000-8000-000000000001', true)$q$, false, 'Cabang utama tidak bisa diarsipkan');
select uji_coba('Cabang B dengan tiket Pengerjaan ditolak', $q$select set_outlet_archived('0a000000-0000-4000-8000-000000000002', true)$q$, false, 'masih punya 1 tiket yang belum selesai');

reset role;
-- Biaya final diisi: sejak 0123 tiket yang menjadi Lunas dengan biaya Rp0 butuh entri alasan, dan fixture ini bukan soal itu.
update services set status = 'lunas', final_cost = 100000 where id = 'd9000000-0000-4000-8000-000000000001';
set local role authenticated;
select uji_coba('Tiket Lunas, tapi akun kas bersaldo Rp50.000: ditolak', $q$select set_outlet_archived('0a000000-0000-4000-8000-000000000002', true)$q$, false, 'akun kas bersaldo');

reset role;
update wallets set balance = 0 where id = 'b9000000-0000-4000-8000-000000000001';
set local role authenticated;

-- Admin bukan Pemilik.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select uji_coba('Admin tidak bisa mengarsipkan', $q$select set_outlet_archived('0a000000-0000-4000-8000-000000000002', true)$q$, false, 'Hanya Pemilik');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

select uji_coba('Pemilik mengarsipkan Cabang B (tiket Lunas, kas Rp0)', $q$select set_outlet_archived('0a000000-0000-4000-8000-000000000002', true)$q$, true);
select uji_nilai('...archived_at terisi', $q$select (archived_at is not null)::text from outlets where id = '0a000000-0000-4000-8000-000000000002'$q$, 'true');

-- ---------- penjaga ----------
update outlets set archived_at = null where id = '0a000000-0000-4000-8000-000000000002';
select uji_nilai('UPDATE langsung archived_at lewat REST diabaikan', $q$select (archived_at is not null)::text from outlets where id = '0a000000-0000-4000-8000-000000000002'$q$, 'true');
select uji_coba('Mengganti nama cabang arsip tetap boleh', $q$update outlets set name = 'Cabang B Lama' where id = '0a000000-0000-4000-8000-000000000002'$q$, true);
select uji_nilai('...dan archived_at tetap terisi', $q$select (archived_at is not null)::text from outlets where id = '0a000000-0000-4000-8000-000000000002'$q$, 'true');
select uji_coba('Cabang baru lewat REST tidak bisa lahir sudah diarsipkan', $q$insert into outlets (id, org_id, name, archived_at) values ('0a000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'Cabang C', now())$q$, true);
select uji_nilai('...archived_at dikosongkan', $q$select (archived_at is null)::text from outlets where id = '0a000000-0000-4000-8000-000000000003'$q$, 'true');

select uji_coba('Tiket baru di cabang arsip ditolak', $q$insert into services (id, org_id, service_no, device, customer_name, status, outlet_id) values ('d9000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'B-02', 'Laptop', 'Pak Dedi', 'diterima', '0a000000-0000-4000-8000-000000000002')$q$, false, 'sudah diarsipkan');
select uji_coba('Tiket baru di cabang aktif lolos', $q$insert into services (id, org_id, service_no, device, customer_name, status, outlet_id) values ('d9000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'U-01', 'Laptop', 'Pak Dedi', 'diterima', '0a000000-0000-4000-8000-000000000001')$q$, true);
select uji_coba('Upsert tiket lama milik cabang arsip tetap lolos', $q$insert into services (id, org_id, service_no, device, customer_name, status, outlet_id) values ('d9000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'B-01', 'HP A54', 'Bu Rina Revisi', 'lunas', '0a000000-0000-4000-8000-000000000002') on conflict (id) do update set customer_name = excluded.customer_name$q$, true);

-- ---------- pemulihan ----------
select uji_coba('Pemulihan arsip: hanya Pemilik', $q$select set_outlet_archived('0a000000-0000-4000-8000-000000000002', false)$q$, true);
select uji_nilai('...archived_at kosong lagi', $q$select (archived_at is null)::text from outlets where id = '0a000000-0000-4000-8000-000000000002'$q$, 'true');
select uji_coba('Tiket baru di cabang yang sudah dipulihkan lolos', $q$insert into services (id, org_id, service_no, device, customer_name, status, outlet_id) values ('d9000000-0000-4000-8000-000000000004', current_setting('uji.org')::uuid, 'B-03', 'Laptop', 'Pak Dedi', 'diterima', '0a000000-0000-4000-8000-000000000002')$q$, true);

reset role;
do $$ begin raise notice 'UJI 0119 LULUS'; end $$;
rollback;
