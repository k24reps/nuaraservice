-- ============================================================
-- Uji migrasi 0111 (serah dengan sisa tagihan, L-74b) di PostgreSQL lokal. Satu
-- transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0111_handover_with_balance.sql scripts/simulasi/uji-0111.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal 3333.
-- Contoh: Bu Rina, biaya final Rp450.000, DP Rp100.000, sisa Rp350.000. Baris terakhir
-- yang diharapkan:
--   NOTICE:  UJI 0111 LULUS
-- ============================================================

begin;

\i /tmp/0111_handover_with_balance.sql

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



-- Tiket uji disiapkan tanpa JWT (service_role): penjaga klien tidak berlaku.
select set_config('request.jwt.claims', '', true);
insert into services (id, org_id, service_no, device, customer_name, status, final_cost, down_payment, discount, technician_id, technician_name, history)
select t.id::uuid, current_setting('uji.org')::uuid, t.no, 'Laptop Bu Rina', 'Rina', t.status::service_status, t.final, t.dp, t.disc, t.tech::uuid, t.techname,
       jsonb_build_array(uji_h('diterima'), uji_h('pengerjaan'), uji_h(t.status))
from (values
  ('93000000-0000-4000-8000-000000000001', 'U11-A', 'selesai', 450000, 100000, 0, null, ''),
  ('93000000-0000-4000-8000-000000000002', 'U11-B', 'selesai', 450000, 450000, 0, null, ''),
  ('93000000-0000-4000-8000-000000000003', 'U11-C', 'selesai', 450000, 100000, 350000, null, ''),
  ('93000000-0000-4000-8000-000000000004', 'U11-D', 'lunas', 450000, 100000, 0, null, ''),
  ('93000000-0000-4000-8000-000000000005', 'U11-E', 'batal', 0, 50000, 0, null, ''),
  ('93000000-0000-4000-8000-000000000006', 'U11-F', 'selesai', 450000, 100000, 0, 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama'),
  ('93000000-0000-4000-8000-000000000007', 'U11-G', 'selesai', 450000, 100000, 0, null, '')
) as t(id, no, status, final, dp, disc, tech, techname);

set local role authenticated;

select uji_coba('Admin menyerahkan unit dengan sisa Rp350.000 tanpa alasan: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan serah dengan sisa tagihan.');
select uji_coba('Menambah riwayat tanpa alasan: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true, history = history || jsonb_build_array(uji_h('edit')) where id = '93000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan serah dengan sisa tagihan.');
select uji_coba('Alasan hanya spasi: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true, history = history || jsonb_build_array(uji_h('edit', '   ')) where id = '93000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan serah dengan sisa tagihan.');
select uji_coba('Pemilik juga butuh alasan: ditolak tanpa alasan', '11111111-1111-4111-8111-111111111111', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan serah dengan sisa tagihan.');
select uji_coba('Admin menyerahkan dengan alasan "langganan, bayar besok": diterima', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true, history = history || jsonb_build_array(uji_h('edit'), uji_h('edit', 'langganan, bayar besok')) where id = '93000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Tiket diserahkan, alasan tercatat di riwayat internal', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services s, jsonb_array_elements(s.history) e where s.id = '93000000-0000-4000-8000-000000000001' and s.picked_up and e->>'reason' = 'langganan, bayar besok' and (e->>'internal')::boolean$q$, 1);
select uji_coba('Membatalkan tanda ambil tanpa alasan: diterima', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = false where id = '93000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Diserahkan lagi dengan alasan baru (Pemilik): diterima', '11111111-1111-4111-8111-111111111111', $q$update services set picked_up = true, history = history || jsonb_build_array(uji_h('edit', 'Pemilik mengizinkan lisan')) where id = '93000000-0000-4000-8000-000000000001'$q$, true);

select uji_coba('Selesai dengan sisa nol (DP = biaya final): tanpa alasan diterima', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000002'$q$, true);
select uji_coba('Selesai yang sisanya habis karena diskon (Rp450.000 - 350.000 - DP 100.000): tanpa alasan diterima', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000003'$q$, true);
select uji_coba('Tiket Lunas: tanpa alasan diterima', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000004'$q$, true);
select uji_coba('Tiket Dibatalkan belum dikembalikan: tanpa alasan diterima (P18.4)', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000005'$q$, true);
select uji_coba('Teknisi Rizal menyerahkan tiketnya sendiri dengan sisa tanpa alasan: ditolak', '33333333-3333-4333-8333-333333333333', $q$update services set picked_up = true where id = '93000000-0000-4000-8000-000000000006'$q$, false, 'Isi alasan serah dengan sisa tagihan.');

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin update services set picked_up = true where id = '93000000-0000-4000-8000-000000000007'; raise notice 'ok  tanpa JWT: serah bebas (service_role, migrasi)'; end $$;

reset role;
do $$ begin raise notice 'UJI 0111 LULUS'; end $$;
rollback;
