-- ============================================================
-- Uji migrasi 0117 (uang keluar tak boleh melebihi saldo; pesan stok kurang menyebut sisa; L-81) di
-- PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0117_wallet_covers_and_stock_messages.sql scripts/simulasi/uji-0117.sql
--
-- Pemanggil: Pemilik (1111). Contoh utama: pengeluaran Rp500.000 dari Kas Laci bersaldo Rp300.000 ditolak
-- ("Saldo Kas Laci tidak cukup (tersisa Rp 300.000)"); stok LCD sisa 2 diminta 3 menyebut sisa 2. Baris
-- terakhir yang diharapkan:
--   NOTICE:  UJI 0117 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);
select m.id::text as uji_pemilik from memberships m where m.role = 'owner' limit 1 \gset
select set_config('uji.pemilik', :'uji_pemilik', true);

\i /tmp/0117_wallet_covers_and_stock_messages.sql

create function uji_nilai(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- Menjalankan pernyataan sebagai Pemilik: lolos atau ditolak dengan pesan yang memuat potongan.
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

-- Akun kas uji: Kas Laci Rp300.000, Kas Besar Rp1.000.000, Kas Kosong Rp0.
insert into wallets (id, org_id, name, balance) values
  ('b0000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Kas Laci', 300000),
  ('b0000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'Kas Besar', 1000000),
  ('b0000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'Kas Kosong', 0);
insert into inventory_items (id, org_id, name, stock, cost_price, sell_price) values
  ('c1000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'LCD A54', 2, 150000, 300000);
insert into services (id, org_id, service_no, device, customer_name, status)
values ('d1000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U17-01', 'HP A54', 'Bu Rina', 'pengerjaan');

create function uji_saldo(p_id text) returns text language sql as $$
  select balance::int::text from wallets where id = p_id::uuid $$;
grant execute on function uji_saldo(text) to authenticated;
create function uji_stok() returns text language sql as $$
  select stock::text from inventory_items where id = 'c1000000-0000-4000-8000-000000000001' $$;
grant execute on function uji_stok() to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

-- ---------- pengeluaran baru (record_finance_entry) ----------
select uji_coba('Pengeluaran Rp500.000 dari Kas Laci bersaldo Rp300.000 ditolak (RPC)',
  $q$select record_finance_entry(current_setting('uji.org')::uuid, 'expense', current_date, 'Operasional', 500000, 'b0000000-0000-4000-8000-000000000001', 'Beli galon')$q$,
  false, 'Saldo Kas Laci tidak cukup (tersisa Rp 300.000)');
select uji_nilai('...saldo tak berubah', $q$select uji_saldo('b0000000-0000-4000-8000-000000000001')$q$, '300000');
select uji_nilai('...dan tak ada baris pengeluaran', $q$select count(*)::text from expenses where description = 'Beli galon'$q$, '0');
select uji_coba('Pengeluaran tepat sebesar saldo (Rp300.000) lolos', $q$select record_finance_entry(current_setting('uji.org')::uuid, 'expense', current_date, 'Operasional', 300000, 'b0000000-0000-4000-8000-000000000001', 'Habiskan')$q$, true);
select uji_nilai('...saldo nol', $q$select uji_saldo('b0000000-0000-4000-8000-000000000001')$q$, '0');
select uji_coba('Satu rupiah lagi ditolak (tersisa Rp 0)', $q$select record_finance_entry(current_setting('uji.org')::uuid, 'expense', current_date, 'Operasional', 1, 'b0000000-0000-4000-8000-000000000001', 'Satu')$q$, false, 'tersisa Rp 0');
select uji_coba('Pemasukan boleh walau saldo nol', $q$select record_finance_entry(current_setting('uji.org')::uuid, 'income', current_date, 'Lainnya', 100000, 'b0000000-0000-4000-8000-000000000001', 'Setor')$q$, true);
select uji_coba('...lalu pengeluaran Rp100.000 lolos', $q$select record_finance_entry(current_setting('uji.org')::uuid, 'expense', current_date, 'Operasional', 100000, 'b0000000-0000-4000-8000-000000000001', 'Pakai setoran')$q$, true);

-- Saldo yang sudah minus tetap menolak.
reset role;
update wallets set balance = -9 where id = 'b0000000-0000-4000-8000-000000000003';
set local role authenticated;
select uji_coba('Saldo minus Rp -9: pengeluaran Rp1 ditolak, pesan menyebut tersisa', $q$select record_finance_entry(current_setting('uji.org')::uuid, 'expense', current_date, 'Operasional', 1, 'b0000000-0000-4000-8000-000000000003', 'Minus')$q$, false, 'tersisa Rp -9');
reset role;
update wallets set balance = 0 where id = 'b0000000-0000-4000-8000-000000000003';
set local role authenticated;

-- ---------- ubah pengeluaran (update_finance_entry) ----------
select record_finance_entry(current_setting('uji.org')::uuid, 'expense', current_date, 'Operasional', 200000, 'b0000000-0000-4000-8000-000000000002', 'Ubah aku') as uji_exp \gset
select set_config('uji.exp', :'uji_exp', true);
select uji_nilai('Kas Besar setelah pengeluaran Rp200.000', $q$select uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '800000');
select uji_coba('Naikkan jadi Rp900.000 di akun yang sama: selisih Rp700.000 ada saldonya', $q$select update_finance_entry(current_setting('uji.org')::uuid, 'expense', current_setting('uji.exp')::uuid, current_date, 'Operasional', 900000, 'b0000000-0000-4000-8000-000000000002', 'Ubah aku')$q$, true);
select uji_nilai('...saldo Rp100.000', $q$select uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '100000');
select uji_coba('Naikkan jadi Rp2.000.000: selisih Rp1.100.000 melebihi saldo Rp100.000 ditolak', $q$select update_finance_entry(current_setting('uji.org')::uuid, 'expense', current_setting('uji.exp')::uuid, current_date, 'Operasional', 2000000, 'b0000000-0000-4000-8000-000000000002', 'Ubah aku')$q$, false, 'Saldo Kas Besar tidak cukup (tersisa Rp 100.000)');
select uji_coba('Pindah ke Kas Kosong (saldo 0) ditolak', $q$select update_finance_entry(current_setting('uji.org')::uuid, 'expense', current_setting('uji.exp')::uuid, current_date, 'Operasional', 900000, 'b0000000-0000-4000-8000-000000000003', 'Ubah aku')$q$, false, 'Saldo Kas Kosong tidak cukup (tersisa Rp 0)');
select uji_coba('Turunkan nominal selalu boleh', $q$select update_finance_entry(current_setting('uji.org')::uuid, 'expense', current_setting('uji.exp')::uuid, current_date, 'Operasional', 100000, 'b0000000-0000-4000-8000-000000000002', 'Ubah aku')$q$, true);
select uji_nilai('...saldo kembali Rp900.000', $q$select uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '900000');

-- ---------- bayar gaji ----------
select uji_coba('Bayar gaji Rp1.000.000 dari Kas Besar Rp900.000 ditolak', $q$select pay_salary(current_setting('uji.org')::uuid, current_setting('uji.pemilik')::uuid, 1000000, 0, 'b0000000-0000-4000-8000-000000000002', null, current_date, 'Gaji uji')$q$, false, 'Saldo Kas Besar tidak cukup (tersisa Rp 900.000)');
select uji_coba('Bayar gaji Rp500.000 lolos', $q$select pay_salary(current_setting('uji.org')::uuid, current_setting('uji.pemilik')::uuid, 500000, 0, 'b0000000-0000-4000-8000-000000000002', null, current_date, 'Gaji uji')$q$, true);
select uji_nilai('...saldo Rp400.000', $q$select uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '400000');

-- ---------- barang masuk ----------
select uji_coba('Barang masuk 3 x Rp200.000 = Rp600.000 dari Kas Besar Rp400.000 ditolak', $q$select purchase_inventory_stock(current_setting('uji.org')::uuid, 'c1000000-0000-4000-8000-000000000001', 3, 200000, null, 'b0000000-0000-4000-8000-000000000002')$q$, false, 'Saldo Kas Besar tidak cukup (tersisa Rp 400.000)');
select uji_nilai('...stok tetap 2 (seluruh transaksi dibatalkan)', $q$select uji_stok()$q$, '2');
select uji_coba('Barang masuk 1 x Rp200.000 lolos', $q$select purchase_inventory_stock(current_setting('uji.org')::uuid, 'c1000000-0000-4000-8000-000000000001', 1, 200000, null, 'b0000000-0000-4000-8000-000000000002')$q$, true);
select uji_nilai('...stok 3, saldo Rp200.000', $q$select uji_stok() || '|' || uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '3|200000');
select uji_coba('Barang masuk tanpa akun (pembayaran dicatat di tempat lain) tak dibatasi saldo', $q$select purchase_inventory_stock(current_setting('uji.org')::uuid, 'c1000000-0000-4000-8000-000000000001', 1, 999999, null, null)$q$, true);
select uji_coba('Koreksi stok -10 ditolak dengan sisa stok', $q$select adjust_inventory_stock(current_setting('uji.org')::uuid, 'c1000000-0000-4000-8000-000000000001', -10)$q$, false, 'Stok LCD A54 tinggal 4, perubahan -10 membuatnya negatif');
select uji_coba('Koreksi stok -1 lolos', $q$select adjust_inventory_stock(current_setting('uji.org')::uuid, 'c1000000-0000-4000-8000-000000000001', -1)$q$, true);

-- ---------- pembelian PO ----------
reset role;
insert into purchase_orders (id, org_id, po_number, status, lines)
values ('e1000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'PO-U17', 'ordered',
  jsonb_build_array(jsonb_build_object('itemId','c1000000-0000-4000-8000-000000000001','name','LCD A54','qty',2,'receivedQty',0,'costPrice',150000)));
set local role authenticated;
select uji_coba('Terima PO Rp600.000 dari Kas Besar Rp200.000 ditolak', $q$select receive_goods_v2(current_setting('uji.org')::uuid, 'e1000000-0000-4000-8000-000000000001',
  jsonb_build_array(jsonb_build_object('itemId','c1000000-0000-4000-8000-000000000001','name','LCD A54','qty',2,'receivedQty',2,'costPrice',300000)),
  jsonb_build_array(jsonb_build_object('itemId','c1000000-0000-4000-8000-000000000001','delta',2)),
  'received', null, 'b0000000-0000-4000-8000-000000000002', 600000)$q$, false, 'Saldo Kas Besar tidak cukup (tersisa Rp 200.000)');
select uji_nilai('...stok tak berubah (3) dan PO tetap dipesan', $q$select uji_stok() || '|' || (select status::text from purchase_orders where po_number = 'PO-U17')$q$, '3|ordered');
select uji_coba('Terima PO Rp150.000 lolos', $q$select receive_goods_v2(current_setting('uji.org')::uuid, 'e1000000-0000-4000-8000-000000000001',
  jsonb_build_array(jsonb_build_object('itemId','c1000000-0000-4000-8000-000000000001','name','LCD A54','qty',2,'receivedQty',1,'costPrice',150000)),
  jsonb_build_array(jsonb_build_object('itemId','c1000000-0000-4000-8000-000000000001','delta',1)),
  'partial', null, 'b0000000-0000-4000-8000-000000000002', 150000)$q$, true);

-- ---------- beli dadakan ----------
select uji_coba('Beli dadakan Rp500.000 dari Kas Besar Rp50.000 ditolak', $q$select add_service_modal(current_setting('uji.org')::uuid, 'd1000000-0000-4000-8000-000000000001', 'Konektor LCD', 500000, 'b0000000-0000-4000-8000-000000000002')$q$, false, 'Saldo Kas Besar tidak cukup (tersisa Rp 50.000)');
select add_service_modal(current_setting('uji.org')::uuid, 'd1000000-0000-4000-8000-000000000001', 'Konektor LCD', 30000, 'b0000000-0000-4000-8000-000000000002') as uji_modal \gset
select set_config('uji.modal', :'uji_modal', true);
select uji_nilai('Beli dadakan Rp30.000 lolos, saldo Rp20.000', $q$select uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '20000');
select uji_coba('Ubah modal ke Rp100.000: selisih Rp70.000 melebihi saldo Rp20.000 ditolak', $q$select update_service_modal(current_setting('uji.org')::uuid, 'd1000000-0000-4000-8000-000000000001', current_setting('uji.modal')::uuid, 'Konektor LCD', 100000, 'b0000000-0000-4000-8000-000000000002')$q$, false, 'Saldo Kas Besar tidak cukup (tersisa Rp 20.000)');
select uji_coba('Ubah modal ke Rp50.000: selisih Rp20.000 pas dengan saldo, lolos', $q$select update_service_modal(current_setting('uji.org')::uuid, 'd1000000-0000-4000-8000-000000000001', current_setting('uji.modal')::uuid, 'Konektor LCD', 50000, 'b0000000-0000-4000-8000-000000000002')$q$, true);
select uji_nilai('...saldo Rp0', $q$select uji_saldo('b0000000-0000-4000-8000-000000000002')$q$, '0');

-- ---------- pesan stok kurang ----------
select uji_nilai('Stok LCD sekarang 4', $q$select uji_stok()$q$, '4');
select uji_coba('Pakai 5 sparepart padahal stok LCD tinggal 4: ditolak dengan sisa dan jumlah diminta', $q$select update_service_parts(current_setting('uji.org')::uuid, 'd1000000-0000-4000-8000-000000000001',
  jsonb_build_array(jsonb_build_object('itemId','c1000000-0000-4000-8000-000000000001','name','LCD A54','qty',5,'costPrice',150000,'sellPrice',0,'deducted',true,'kind','inventory')))$q$, false, 'Stok LCD A54 tinggal 4, diminta 5');
select uji_nilai('...stok tak berubah', $q$select uji_stok()$q$, '4');

-- ---------- hak akses pembantu ----------
select uji_coba('Pembantu cek saldo tertutup bagi klien', $q$select assert_wallet_covers(current_setting('uji.org')::uuid, 'b0000000-0000-4000-8000-000000000001', 1)$q$, false, 'permission denied');

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin raise notice 'UJI 0117 LULUS'; end $$;
rollback;
