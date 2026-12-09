-- ============================================================
-- Uji migrasi 0105 (satu toko per database; L-44) di PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0105_nuara_single_shop.sql scripts/simulasi/uji-0105.sql
--
-- Contoh utama: toko "Nuara Service" sudah ada (satu-toko.sql). Akun lain tanpa membership (55555555) membuka
-- wizard dan memanggil create_organization: ditolak "Toko sudah dibuat" dengan hint single_shop, dan jumlah toko
-- tetap 1. Pemilik toko yang sama pun ditolak. Tanpa login ditolak. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0105 LULUS
-- ============================================================

begin;

insert into auth.users (id, email) values ('55555555-5555-4555-8555-555555555555', 'akun-uji@example.com');

\i /tmp/0105_nuara_single_shop.sql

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
declare v_ok boolean := true; v_msg text := ''; v_hint text := '';
begin
  begin
    execute p_sql;
  exception when others then
    v_ok := false;
    v_msg := sqlerrm;
    get stacked diagnostics v_hint = pg_exception_hint;
  end;
  assert v_ok = p_ok, format('%s: harapan %s, hasil %s (%s)', p_nama, p_ok, v_ok, v_msg);
  if p_pesan is not null then
    assert v_msg like '%' || p_pesan || '%' or v_hint = p_pesan,
      format('%s: pesan "%s" / hint "%s" tidak memuat "%s"', p_nama, v_msg, v_hint, p_pesan);
  end if;
  raise notice 'ok  %', p_nama;
end $$;
grant execute on function uji_nilai(text, text, text) to authenticated;
grant execute on function uji_coba(text, text, boolean, text) to authenticated;

select uji_nilai('Awal: tepat satu toko', $q$select count(*)::text from organizations$q$, '1');

set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select uji_coba('Akun tanpa membership: toko kedua ditolak', $q$select create_organization('Toko Kedua', 'Orang Lain')$q$, false, 'Toko sudah dibuat');
select uji_coba('...dengan hint single_shop', $q$select create_organization('Toko Kedua', 'Orang Lain')$q$, false, 'single_shop');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select uji_coba('Pemilik toko yang sama pun ditolak', $q$select create_organization('Nuara Cabang', 'Pemilik Uji')$q$, false, 'Toko sudah dibuat');

select set_config('request.jwt.claims', '', true);
select uji_coba('Tanpa login ditolak', $q$select create_organization('Anonim', 'Anonim')$q$, false, 'Not authenticated');

reset role;
select uji_nilai('Akhir: jumlah toko tetap 1', $q$select count(*)::text from organizations$q$, '1');
select uji_nilai('...dan akun uji tidak punya membership', $q$select count(*)::text from memberships where user_id = '55555555-5555-4555-8555-555555555555'$q$, '0');

do $$ begin raise notice 'UJI 0105 LULUS'; end $$;
rollback;
