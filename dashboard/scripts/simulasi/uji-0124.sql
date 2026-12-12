-- ============================================================
-- Uji migrasi 0124 (jenis part pada pembelian luar; L-102) di PostgreSQL lokal. Satu transaksi + ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0124_modal_part_type.sql scripts/simulasi/uji-0124.sql
--
-- Pemanggil: Pemilik (1111), Admin (2222), Teknisi (3333). Contoh utama: Admin Sari mencatat pembelian luar
-- "Beli LCD di toko sebelah" Rp450.000 berjenis LCD; "lcd   layar" dirapikan; bundel lama (tanpa jenis)
-- tetap jalan dan jenis yang sudah ada dipertahankan saat nama atau nominalnya diubah.
-- Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0124 LULUS
-- ============================================================

begin;

\i /tmp/0124_modal_part_type.sql

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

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

grant execute on function uji_coba(text, text, text, boolean, text) to authenticated;

-- Jenis part baris pembelian luar bernama p_name di tiket U24-A ('-' bila tak ada kuncinya).
create function uji_jenis(p_nama_baris text) returns text language sql security definer as $$
  select coalesce((
    select case when sp ? 'partType' then sp->>'partType' else '-' end
      from services s, jsonb_array_elements(s.spareparts) sp
     where s.service_no = 'U24-A' and sp->>'name' = p_nama_baris
  ), 'tak ada baris')
$$;

-- Tiket dan akun kas uji disiapkan tanpa JWT (service_role).
select set_config('request.jwt.claims', '', true);
insert into wallets (id, org_id, name, balance) values ('95100000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Kas Uji', 1000000);
select '95100000-0000-4000-8000-000000000001'::text as uji_wallet \gset
select set_config('uji.wallet', :'uji_wallet', true);

insert into services (id, org_id, service_no, device, customer_name, status, spareparts)
values ('95000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U24-A', 'Samsung Galaxy A52', 'Rina', 'pengerjaan',
        jsonb_build_array(jsonb_build_object('itemId', null, 'name', 'Part stok', 'qty', 2, 'costPrice', 1000, 'sellPrice', 2000, 'deducted', true, 'kind', 'inventory')));
select '95000000-0000-4000-8000-000000000001'::text as uji_svc \gset
select set_config('uji.svc', :'uji_svc', true);

set local role authenticated;

-- ---------- tidak ada dua fungsi bersaing ----------
select uji_db('Hanya satu add_service_modal (tanpa "function is not unique")', $q$select count(*)::text from pg_proc where proname = 'add_service_modal'$q$, '1');
select uji_db('Hanya satu update_service_modal', $q$select count(*)::text from pg_proc where proname = 'update_service_modal'$q$, '1');
select uji_db('Authenticated boleh menjalankan add_service_modal baru',
  $q$select has_function_privilege('authenticated', 'add_service_modal(uuid, uuid, text, numeric, uuid, text)', 'execute')::text$q$, 'true');
select uji_db('Authenticated boleh menjalankan update_service_modal baru',
  $q$select has_function_privilege('authenticated', 'update_service_modal(uuid, uuid, uuid, text, numeric, uuid, text)', 'execute')::text$q$, 'true');
select uji_db('Anon tidak boleh menjalankan add_service_modal',
  $q$select has_function_privilege('anon', 'add_service_modal(uuid, uuid, text, numeric, uuid, text)', 'execute')::text$q$, 'false');
select uji_db('Anon tidak boleh menjalankan update_service_modal',
  $q$select has_function_privilege('anon', 'update_service_modal(uuid, uuid, uuid, text, numeric, uuid, text)', 'execute')::text$q$, 'false');

-- ---------- A. tambah dengan jenis ----------
select uji_coba('Admin mencatat "Beli LCD di toko sebelah" Rp450.000 berjenis LCD', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli LCD di toko sebelah', 450000, current_setting('uji.wallet')::uuid, 'LCD')$q$, true);
select uji_db('...baris tersimpan berjenis LCD', $q$select uji_jenis('Beli LCD di toko sebelah')$q$, 'LCD');
select uji_db('...saldo Rp550.000 (uang tetap bergerak sebagaimana mestinya)', $q$select balance::bigint::text from wallets where id = current_setting('uji.wallet')::uuid$q$, '550000');
select uji_db('...pengeluaran Sparepart Rp450.000 tercatat', $q$select amount::bigint::text from expenses where description like 'Modal servis U24-A — Beli LCD di toko sebelah'$q$, '450000');

-- ---------- B. isian dirapikan ----------
select uji_coba('Jenis "  lcd   layar  " dirapikan', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli layar', 1000, current_setting('uji.wallet')::uuid, '  lcd   layar  ')$q$, true);
select uji_db('...tersimpan "lcd layar"', $q$select uji_jenis('Beli layar')$q$, 'lcd layar');
select uji_coba('Jenis 80 huruf dipotong 60', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli panjang', 1000, current_setting('uji.wallet')::uuid, repeat('x', 80))$q$, true);
select uji_db('...panjang jenis 60', $q$select length(uji_jenis('Beli panjang'))::text$q$, '60');

-- ---------- C. bundel lama dan jenis kosong ----------
select uji_coba('Bundel lama: lima argumen tetap jalan', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli kabel flexi', 35000, current_setting('uji.wallet')::uuid)$q$, true);
select uji_db('...baris tanpa kunci jenis ("Belum digolongkan")', $q$select uji_jenis('Beli kabel flexi')$q$, '-');
select uji_coba('Jenis kosong ''''', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli lem', 1000, current_setting('uji.wallet')::uuid, '')$q$, true);
select uji_db('...baris tanpa kunci jenis', $q$select uji_jenis('Beli lem')$q$, '-');
select uji_coba('Jenis hanya spasi', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli sekrup', 1000, current_setting('uji.wallet')::uuid, '   ')$q$, true);
select uji_db('...baris tanpa kunci jenis', $q$select uji_jenis('Beli sekrup')$q$, '-');

-- ---------- D. aturan lama tetap ----------
select uji_coba('Nominal tak bulat tetap ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli x', 100.5, current_setting('uji.wallet')::uuid, 'LCD')$q$, false, 'rupiah bulat');
select uji_coba('Keterangan kosong tetap ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, '  ', 1000, current_setting('uji.wallet')::uuid, 'LCD')$q$, false, 'Isi keterangan modal');
select uji_coba('Teknisi tak boleh mencatat pembelian luar', '33333333-3333-4333-8333-333333333333',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli y', 1000, current_setting('uji.wallet')::uuid, 'LCD')$q$, false, 'Forbidden');
select uji_coba('Saldo kurang tetap ditolak (jenis tak mengubahnya)', '22222222-2222-4222-8222-222222222222',
  $q$select add_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, 'Beli mahal', 99000000, current_setting('uji.wallet')::uuid, 'LCD')$q$, false, 'tidak cukup');

-- ---------- E. ubah ----------
select exp.id::text as uji_exp_lcd from expenses exp where exp.description = 'Modal servis U24-A — Beli LCD di toko sebelah' \gset
select exp.id::text as uji_exp_flexi from expenses exp where exp.description = 'Modal servis U24-A — Beli kabel flexi' \gset
select set_config('uji.exp_lcd', :'uji_exp_lcd', true);
select set_config('uji.exp_flexi', :'uji_exp_flexi', true);

select uji_coba('Bundel lama mengubah nama dan nominal (enam argumen, tanpa jenis)', '22222222-2222-4222-8222-222222222222',
  $q$select update_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, current_setting('uji.exp_lcd')::uuid, 'Beli LCD A52', 460000, current_setting('uji.wallet')::uuid)$q$, true);
select uji_db('...jenis LCD DIPERTAHANKAN walau nama berubah', $q$select uji_jenis('Beli LCD A52')$q$, 'LCD');
-- 1.000.000 - 450.000 - 1.000 - 1.000 - 35.000 - 1.000 - 1.000 = 511.000, lalu selisih Rp10.000 keluar.
select uji_db('...saldo Rp501.000 (selisih Rp10.000 keluar)', $q$select balance::bigint::text from wallets where id = current_setting('uji.wallet')::uuid$q$, '501000');

select uji_coba('Ubah jenis ke "Layar"', '22222222-2222-4222-8222-222222222222',
  $q$select update_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, current_setting('uji.exp_lcd')::uuid, 'Beli LCD A52', 460000, current_setting('uji.wallet')::uuid, 'Layar')$q$, true);
select uji_db('...jenis Layar', $q$select uji_jenis('Beli LCD A52')$q$, 'Layar');
select uji_db('...saldo tak berubah (hanya jenis)', $q$select balance::bigint::text from wallets where id = current_setting('uji.wallet')::uuid$q$, '501000');

select uji_coba('Baris lama tanpa jenis diberi jenis "Kabel"', '22222222-2222-4222-8222-222222222222',
  $q$select update_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, current_setting('uji.exp_flexi')::uuid, 'Beli kabel flexi', 35000, current_setting('uji.wallet')::uuid, ' Kabel ')$q$, true);
select uji_db('...jenis Kabel (dirapikan)', $q$select uji_jenis('Beli kabel flexi')$q$, 'Kabel');
select uji_db('...baris lain tak tersentuh (LCD A52 tetap Layar)', $q$select uji_jenis('Beli LCD A52')$q$, 'Layar');

select uji_coba('Jenis kosong pada ubah menghapus jenisnya', '22222222-2222-4222-8222-222222222222',
  $q$select update_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, current_setting('uji.exp_flexi')::uuid, 'Beli kabel flexi', 35000, current_setting('uji.wallet')::uuid, '')$q$, true);
select uji_db('...kunci jenis hilang', $q$select uji_jenis('Beli kabel flexi')$q$, '-');

select uji_db('Baris part stok tak tersentuh (tetap tanpa kunci jenis, qty 2)',
  $q$select (sp ? 'partType')::text || '|' || (sp->>'qty') from services s, jsonb_array_elements(s.spareparts) sp where s.service_no = 'U24-A' and sp->>'name' = 'Part stok'$q$, 'false|2');

select uji_coba('Menghapus satu pembelian luar (RPC lama, tak diubah 0124)', '22222222-2222-4222-8222-222222222222',
  $q$select remove_service_modal(current_setting('uji.org')::uuid, current_setting('uji.svc')::uuid, current_setting('uji.exp_flexi')::uuid)$q$, true);
select uji_db('...baris yang dihapus hilang', $q$select uji_jenis('Beli kabel flexi')$q$, 'tak ada baris');
select uji_db('...baris lain tetap berjenis Layar', $q$select uji_jenis('Beli LCD A52')$q$, 'Layar');

-- ---------- F. pulihkan cadangan membawa jenis ----------
reset role;
select set_config('request.jwt.claims', '', true);
select jsonb_build_object(
  'customers', coalesce((select jsonb_agg(to_jsonb(c)) from customers c), '[]'::jsonb),
  'services', (select jsonb_agg(to_jsonb(s) || jsonb_build_object('customer_phone', '')) from services s where s.service_no = 'U24-A')
) as uji_payload \gset
set local role authenticated;
select uji_coba('Pemilik memulihkan cadangan berisi baris berjenis', '11111111-1111-4111-8111-111111111111',
  format('select restore_org_data(%L::uuid, %L::jsonb)', current_setting('uji.org'), :'uji_payload'), true);
select uji_db('...jenis Layar ikut pulih', $q$select uji_jenis('Beli LCD A52')$q$, 'Layar');

reset role;
do $$ begin raise notice 'UJI 0124 LULUS'; end $$;
rollback;
