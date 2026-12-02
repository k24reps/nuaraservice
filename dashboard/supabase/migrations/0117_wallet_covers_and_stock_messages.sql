-- 0117 (Nuara L-81): uang keluar tak boleh melebihi saldo akun; pesan stok kurang menyebut sisa stok.
--
-- Keputusan Pemilik P18.25 dan P18.26 (PRD F-09.4, F-11.2, AFD F-09 dan F-11, IPD G-29 dan G-31):
--
--   A. `assert_wallet_covers(org, akun, jumlah)` menolak uang keluar yang melebihi saldo akun dengan pesan
--      "Saldo <akun> tidak cukup (tersisa Rp<x>)". Baris akun dikunci (FOR UPDATE), jadi dua pengeluaran
--      bersamaan tak bisa sama-sama lolos. Dipasang di setiap jalur uang keluar yang belum menolak:
--        record_finance_entry (pengeluaran baru), update_finance_entry (pengeluaran diubah: yang dihitung
--        selisihnya bila akunnya sama), pay_salary (gaji penuh dikurangi potongan kasbon),
--        purchase_inventory_stock (barang masuk), receive_goods_v2 (pembelian PO),
--        add_service_modal dan update_service_modal (beli dadakan).
--      Sudah menolak sejak sebelumnya dan TIDAK diubah: pindah saldo (transfer_wallet, 0086) dan pengembalian
--      kelebihan bayar serta refund DP (settle_service, cancel_service). Pembatalan penjualan dan penghapusan
--      pemasukan (pemasukan dibalik) bukan uang keluar yang dimaksud PRD F-11.2 dan tak berubah.
--      Saldo yang sudah minus tetap menolak setiap uang keluar berikutnya ("tersisa -Rp<x>").
--   B. Pesan stok kurang menyebut sisa stok: update_service_parts "Stok <nama> tinggal <n>, diminta <m>",
--      adjust_inventory_stock "Stok <nama> tinggal <n>, perubahan <d> membuatnya negatif".
--
-- Sembilan fungsi ditulis ulang dari definisi terakhirnya (0069, 0071, 0087, 0091, 0093, 0096, 0098) dengan
-- penyisipan di atas; selain itu isinya tak diubah. Hak akses tetap (CREATE OR REPLACE mempertahankannya).
-- Idempoten.

create or replace function assert_wallet_covers(p_org_id uuid, p_wallet_id uuid, p_need numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_balance numeric;
  v_name text;
begin
  if coalesce(p_need, 0) <= 0 then
    return;
  end if;
  select balance, name into v_balance, v_name
    from wallets
   where id = p_wallet_id and org_id = p_org_id
   for update;
  -- Akun yang tak ada dilaporkan oleh pemanggil dengan pesannya sendiri.
  if not found then
    return;
  end if;
  if v_balance < p_need then
    raise exception 'Saldo % tidak cukup (tersisa %)', v_name, fm_rp(v_balance);
  end if;
end;
$$;
revoke all on function assert_wallet_covers(uuid, uuid, numeric) from public, anon, authenticated;

create or replace function record_finance_entry(
  p_org_id uuid,
  p_kind text,
  p_date date,
  p_category text,
  p_amount numeric,
  p_wallet_id uuid,
  p_description text default '',
  p_outlet_id uuid default null,
  p_employee_id uuid default null
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_id uuid;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if not can_use_outlet(p_org_id, p_outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Nominal harus lebih dari 0'; end if;
  perform 1 from wallets where id = p_wallet_id and org_id = p_org_id;
  if not found then raise exception 'Wallet tidak ditemukan'; end if;
  if p_employee_id is not null then
    perform 1 from memberships where id = p_employee_id and org_id = p_org_id;
    if not found then raise exception 'Karyawan tidak ditemukan'; end if;
  end if;
  perform assert_entry_date(coalesce(p_date, current_date));
  -- Pelunasan tiket & penjualan Kasir sudah mencatat pemasukannya sendiri;
  -- kategori ini dari Keuangan = dihitung dua kali.
  if p_kind = 'income' and p_category in ('Servis', 'Penjualan') then
    raise exception 'Pemasukan Servis dan Penjualan tercatat otomatis dari tiket dan Kasir — pilih kategori lain';
  end if;

  if p_kind = 'income' then
    insert into incomes (org_id, outlet_id, date, category, amount, wallet_id, description, service_id, employee_id)
    values (p_org_id, p_outlet_id, coalesce(p_date, current_date), p_category, p_amount,
            p_wallet_id, coalesce(p_description, ''), null, p_employee_id)
    returning id into v_id;
    update wallets set balance = balance + p_amount, updated_at = now()
      where id = p_wallet_id and org_id = p_org_id;
  elsif p_kind = 'expense' then
    perform assert_wallet_covers(p_org_id, p_wallet_id, p_amount);
    insert into expenses (org_id, outlet_id, date, category, amount, wallet_id, description, employee_id)
    values (p_org_id, p_outlet_id, coalesce(p_date, current_date), p_category, p_amount,
            p_wallet_id, coalesce(p_description, ''), p_employee_id)
    returning id into v_id;
    update wallets set balance = balance - p_amount, updated_at = now()
      where id = p_wallet_id and org_id = p_org_id;
  else
    raise exception 'Jenis transaksi tidak valid';
  end if;

  return v_id;
end;
$$;

create or replace function update_finance_entry(
  p_org_id uuid,
  p_kind text,
  p_id uuid,
  p_date date,
  p_category text,
  p_amount numeric,
  p_wallet_id uuid,
  p_description text default ''
) returns void
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_inc incomes%rowtype;
  v_exp expenses%rowtype;
  v_old_wallet uuid;
  v_old_amount numeric;
  v_sign int;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Nominal harus lebih dari 0'; end if;
  perform 1 from wallets where id = p_wallet_id and org_id = p_org_id;
  if not found then raise exception 'Wallet tidak ditemukan'; end if;
  perform assert_entry_date(coalesce(p_date, current_date));

  if p_kind = 'income' then
    select * into v_inc from incomes where id = p_id and org_id = p_org_id for update;
    if not found then raise exception 'Transaksi tidak ditemukan'; end if;
    if v_inc.service_id is not null or v_inc.sale_id is not null then
      raise exception 'Pemasukan ini berasal dari tiket servis atau penjualan. Ubah dari halaman asalnya.';
    end if;
    perform assert_open_month(v_inc.date, 'Transaksi');
    v_old_wallet := v_inc.wallet_id;
    v_old_amount := v_inc.amount;
    v_sign := 1;

    update incomes
      set date = coalesce(p_date, date), category = p_category, amount = p_amount,
          wallet_id = p_wallet_id, description = coalesce(p_description, ''), updated_at = now()
      where id = p_id and org_id = p_org_id;
  elsif p_kind = 'expense' then
    select * into v_exp from expenses where id = p_id and org_id = p_org_id for update;
    if not found then raise exception 'Transaksi tidak ditemukan'; end if;
    if v_exp.po_id is not null or v_exp.description like 'Modal servis %' then
      raise exception 'Pengeluaran ini terikat Purchase Order atau tiket servis. Ubah dari halaman asalnya.';
    end if;
    perform assert_open_month(v_exp.date, 'Transaksi');
    v_old_wallet := v_exp.wallet_id;
    v_old_amount := v_exp.amount;
    v_sign := -1;
    -- Uang keluar tak boleh melebihi saldo (L-81): yang dihitung selisihnya bila akunnya sama.
    perform assert_wallet_covers(
      p_org_id, p_wallet_id,
      p_amount - case when v_old_wallet = p_wallet_id then v_old_amount else 0 end);

    update expenses
      set date = coalesce(p_date, date), category = p_category, amount = p_amount,
          wallet_id = p_wallet_id, description = coalesce(p_description, ''), updated_at = now()
      where id = p_id and org_id = p_org_id;
  else
    raise exception 'Jenis transaksi tidak valid';
  end if;

  -- Saldo: tarik nilai lama dari wallet lama, terapkan nilai baru di wallet baru.
  update wallets set balance = balance - v_sign * v_old_amount, updated_at = now()
    where id = v_old_wallet and org_id = p_org_id;
  update wallets set balance = balance + v_sign * p_amount, updated_at = now()
    where id = p_wallet_id and org_id = p_org_id;
end;
$$;

create or replace function pay_salary(
  p_org_id uuid,
  p_employee_id uuid,
  p_gross numeric,
  p_advance_deduction numeric,
  p_wallet_id uuid,
  p_outlet_id uuid default null,
  p_date date default null,
  p_description text default ''
) returns void
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_name text;
  v_deduct numeric := coalesce(p_advance_deduction, 0);
  v_outstanding numeric;
  v_date date := coalesce(p_date, current_date);
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if not can_use_outlet(p_org_id, p_outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;
  if coalesce(p_gross, 0) <= 0 then raise exception 'Gaji harus lebih dari 0'; end if;
  if v_deduct < 0 then raise exception 'Potongan kasbon tidak boleh negatif'; end if;
  if v_deduct > p_gross then raise exception 'Potongan kasbon melebihi gaji'; end if;
  perform assert_entry_date(v_date);

  select name into v_name from memberships where id = p_employee_id and org_id = p_org_id;
  if v_name is null then raise exception 'Karyawan tidak ditemukan'; end if;
  perform 1 from wallets where id = p_wallet_id and org_id = p_org_id for update;
  if not found then raise exception 'Wallet tidak ditemukan'; end if;
  -- Yang keluar dari akun = gaji penuh dikurangi potongan kasbon (potongan masuk lagi sebagai pelunasan).
  perform assert_wallet_covers(p_org_id, p_wallet_id, p_gross - v_deduct);

  if v_deduct > 0 then
    select coalesce(sum(amount) filter (where src = 'adv'), 0) - coalesce(sum(amount) filter (where src = 'paid'), 0)
      into v_outstanding
      from (
        select 'adv' as src, amount from expenses
         where org_id = p_org_id and employee_id = p_employee_id and deleted_at is null and category = 'Kasbon Karyawan'
        union all
        select 'paid', amount from incomes
         where org_id = p_org_id and employee_id = p_employee_id and deleted_at is null and category = 'Pelunasan Kasbon'
      ) t;
    if v_deduct > v_outstanding then
      raise exception 'Potongan melebihi sisa kasbon % (sisa %)', v_name, v_outstanding;
    end if;
  end if;

  -- Gaji penuh = beban (overhead); potongan kasbon = pelunasan piutang (bukan omzet).
  insert into expenses (org_id, outlet_id, date, category, amount, wallet_id, description, employee_id)
  values (p_org_id, p_outlet_id, v_date, 'Gaji', p_gross, p_wallet_id,
          coalesce(nullif(trim(p_description), ''), 'Gaji ' || v_name), p_employee_id);
  if v_deduct > 0 then
    insert into incomes (org_id, outlet_id, date, category, amount, wallet_id, description, service_id, employee_id)
    values (p_org_id, p_outlet_id, v_date, 'Pelunasan Kasbon', v_deduct, p_wallet_id,
            'Potong kasbon ' || v_name || ' (gaji)', null, p_employee_id);
  end if;
  update wallets set balance = balance - (p_gross - v_deduct), updated_at = now()
    where id = p_wallet_id and org_id = p_org_id;
end;
$$;

create or replace function purchase_inventory_stock(
  p_org_id uuid,
  p_item_id uuid,
  p_qty integer,
  p_unit_cost numeric,
  p_outlet_id uuid default null,
  p_wallet_id uuid default null
) returns integer
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_stock integer;
  v_cost numeric;
  v_name text;
  v_amount numeric;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if not can_use_outlet(p_org_id, p_outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'Jumlah pembelian harus lebih dari 0'; end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'Harga beli tidak valid'; end if;

  select stock, cost_price, name into v_stock, v_cost, v_name from inventory_items
    where id = p_item_id and org_id = p_org_id
    for update;
  if not found then raise exception 'Item inventory tidak ditemukan'; end if;

  update inventory_items
    set stock = stock + p_qty,
        -- HPP rata-rata tertimbang: (stok lama × HPP lama + qty × harga beli) / stok baru.
        cost_price = case
          when v_stock <= 0 then p_unit_cost
          else round((v_stock * v_cost + p_qty * p_unit_cost) / (v_stock + p_qty), 2)
        end,
        updated_at = now()
    where id = p_item_id and org_id = p_org_id
    returning stock into v_stock;

  v_amount := p_qty * p_unit_cost;
  if p_wallet_id is not null and v_amount > 0 then
    perform assert_wallet_covers(p_org_id, p_wallet_id, v_amount);
    -- Cabang wallet vs cabang pengeluaran dijaga trigger assert_wallet_outlet (0095).
    insert into expenses (org_id, outlet_id, date, category, amount, wallet_id, description)
    values (p_org_id, p_outlet_id, current_date, 'Sparepart', v_amount, p_wallet_id,
            'Pembelian stok ' || v_name || ' ×' || p_qty);
    update wallets set balance = balance - v_amount, updated_at = now()
      where id = p_wallet_id and org_id = p_org_id;
    if not found then raise exception 'Wallet tidak ditemukan'; end if;
  end if;

  return v_stock;
end;
$$;

create or replace function receive_goods_v2(
  p_org_id uuid,
  p_po_id uuid,
  p_lines jsonb,
  p_deltas jsonb,
  p_status text,
  p_outlet_id uuid default null,
  p_wallet_id uuid default null,
  p_amount numeric default 0
) returns void
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_delta jsonb;
  v_po_number text;
  v_po_status po_status;
  v_qty numeric;
  v_unit numeric;
  v_stock integer;
  v_cost numeric;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if not can_use_outlet(p_org_id, p_outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;

  select po_number, status into v_po_number, v_po_status from purchase_orders
    where id = p_po_id and org_id = p_org_id
    for update;
  if v_po_number is null then raise exception 'PO not found'; end if;
  if v_po_status = 'cancelled' then
    raise exception 'PO % sudah dibatalkan — buat PO baru untuk penerimaan ini', v_po_number;
  end if;

  for v_delta in select * from jsonb_array_elements(p_deltas) loop
    v_qty := (v_delta->>'delta')::numeric;
    select stock, cost_price into v_stock, v_cost from inventory_items
      where id = (v_delta->>'itemId')::uuid and org_id = p_org_id
      for update;
    -- Dulu baris ini dilewati diam-diam: PO jadi "Diterima Lengkap" dan uangnya
    -- keluar, tapi stoknya tak pernah bertambah.
    if not found then
      raise exception 'Barang di PO % sudah dihapus dari inventori — kembalikan barangnya atau batalkan PO ini', v_po_number;
    end if;
    v_unit := null;
    select nullif(l->>'costPrice', '')::numeric into v_unit
      from jsonb_array_elements(p_lines) l
      where l->>'itemId' = v_delta->>'itemId'
      limit 1;
    update inventory_items
      set stock = stock + v_qty,
          -- HPP rata-rata tertimbang: (stok lama × HPP lama + qty masuk × harga beli) / stok baru.
          cost_price = case
            when v_qty <= 0 or v_unit is null then cost_price
            when v_stock <= 0 then v_unit
            else round((v_stock * v_cost + v_qty * v_unit) / (v_stock + v_qty), 2)
          end,
          updated_at = now()
      where id = (v_delta->>'itemId')::uuid and org_id = p_org_id;
  end loop;

  update purchase_orders
    set lines = p_lines,
        status = p_status::po_status,
        received_at = case when p_status = 'received' then current_date else received_at end,
        updated_at = now()
    where id = p_po_id and org_id = p_org_id;

  if p_amount > 0 then
    if p_wallet_id is not null then
      perform assert_wallet_covers(p_org_id, p_wallet_id, p_amount);
    end if;
    insert into expenses (org_id, outlet_id, date, category, amount, wallet_id, description, po_id)
    values (p_org_id, p_outlet_id, current_date, 'Sparepart', p_amount, p_wallet_id,
            'Pembelian stok PO ' || v_po_number, p_po_id);
    if p_wallet_id is not null then
      update wallets set balance = balance - p_amount, updated_at = now()
        where id = p_wallet_id and org_id = p_org_id;
    end if;
  end if;
end;
$$;

create or replace function add_service_modal(
  p_org_id uuid,
  p_service_id uuid,
  p_name text,
  p_amount numeric,
  p_wallet_id uuid
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_svc services%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if v_name = '' then raise exception 'Isi keterangan modal'; end if;
  if coalesce(p_amount, 0) <= 0 or p_amount <> trunc(p_amount) then
    raise exception 'Nominal modal harus rupiah bulat lebih dari 0';
  end if;

  select * into v_svc from services where id = p_service_id and org_id = p_org_id for update;
  if not found then raise exception 'Tiket servis tidak ditemukan'; end if;
  if not can_use_outlet(p_org_id, v_svc.outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;
  if v_svc.status = 'batal' then raise exception 'Tiket yang dibatalkan tidak bisa diubah'; end if;

  perform assert_wallet_covers(p_org_id, p_wallet_id, p_amount);
  update wallets set balance = balance - p_amount, updated_at = now()
    where id = p_wallet_id and org_id = p_org_id;
  if not found then raise exception 'Wallet tidak ditemukan'; end if;

  insert into expenses (org_id, outlet_id, date, category, amount, wallet_id, description)
  values (p_org_id, v_svc.outlet_id, current_date, 'Sparepart', p_amount, p_wallet_id,
          'Modal servis ' || v_svc.service_no || ' — ' || v_name)
  returning id into v_id;

  update services
    set spareparts = coalesce(spareparts, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'itemId', null, 'name', v_name, 'qty', 1, 'costPrice', p_amount, 'sellPrice', 0,
          'deducted', false, 'kind', 'manual', 'expenseId', v_id, 'walletId', p_wallet_id)),
        updated_at = now()
    where id = p_service_id;
  return v_id;
end;
$$;

create or replace function update_service_modal(
  p_org_id uuid,
  p_service_id uuid,
  p_expense_id uuid,
  p_name text,
  p_amount numeric,
  p_wallet_id uuid
) returns void
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_svc services%rowtype;
  v_exp expenses%rowtype;
  v_has_exp boolean;
  v_name text := btrim(coalesce(p_name, ''));
  v_money boolean;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if v_name = '' then raise exception 'Isi keterangan modal'; end if;
  if coalesce(p_amount, 0) <= 0 or p_amount <> trunc(p_amount) then
    raise exception 'Nominal modal harus rupiah bulat lebih dari 0';
  end if;

  select * into v_svc from services where id = p_service_id and org_id = p_org_id for update;
  if not found then raise exception 'Tiket servis tidak ditemukan'; end if;
  if not can_use_outlet(p_org_id, v_svc.outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;
  if v_svc.status = 'batal' then raise exception 'Tiket yang dibatalkan tidak bisa diubah'; end if;
  if not exists (
    select 1 from jsonb_array_elements(coalesce(v_svc.spareparts, '[]'::jsonb)) sp
    where sp->>'kind' = 'manual' and sp->>'expenseId' = p_expense_id::text
  ) then
    raise exception 'Baris modal tidak ditemukan — muat ulang lalu coba lagi';
  end if;

  select * into v_exp from expenses where id = p_expense_id and org_id = p_org_id for update;
  v_has_exp := found;
  -- Pengeluarannya sudah dihapus dari Keuangan (saldo sudah dikembalikan di sana):
  -- nilai baru dibukukan ulang sebagai pengeluaran hari ini.
  v_money := not v_has_exp or v_exp.amount <> p_amount or v_exp.wallet_id <> p_wallet_id;
  if v_has_exp and v_money then
    perform assert_open_month(v_exp.date, 'Modal servis');
  end if;

  if v_money then
    perform wallet_transfer_lock(p_org_id, array[p_wallet_id, v_exp.wallet_id]);
    perform 1 from wallets where id = p_wallet_id and org_id = p_org_id;
    if not found then raise exception 'Wallet tidak ditemukan'; end if;
    -- Selisih saja bila akunnya sama: nominal lama dikembalikan lebih dulu (L-81).
    perform assert_wallet_covers(
      p_org_id, p_wallet_id,
      p_amount - case when v_has_exp and v_exp.wallet_id = p_wallet_id then v_exp.amount else 0 end);
    if v_has_exp then
      update wallets set balance = balance + v_exp.amount, updated_at = now()
        where id = v_exp.wallet_id and org_id = p_org_id;
    end if;
    update wallets set balance = balance - p_amount, updated_at = now()
      where id = p_wallet_id and org_id = p_org_id;
  end if;

  if v_has_exp then
    update expenses
      set amount = p_amount, wallet_id = p_wallet_id,
          description = 'Modal servis ' || v_svc.service_no || ' — ' || v_name, updated_at = now()
      where id = p_expense_id;
  else
    insert into expenses (id, org_id, outlet_id, date, category, amount, wallet_id, description)
    values (p_expense_id, p_org_id, v_svc.outlet_id, current_date, 'Sparepart', p_amount, p_wallet_id,
            'Modal servis ' || v_svc.service_no || ' — ' || v_name);
  end if;

  update services
    set spareparts = (
          select jsonb_agg(
            case when sp->>'kind' = 'manual' and sp->>'expenseId' = p_expense_id::text
                 then sp || jsonb_build_object('name', v_name, 'costPrice', p_amount, 'walletId', p_wallet_id)
                 else sp end
            order by i)
          from jsonb_array_elements(v_svc.spareparts) with ordinality as t(sp, i)
        ),
        updated_at = now()
    where id = p_service_id;
end;
$$;

create or replace function update_service_parts(
  p_org_id uuid,
  p_service_id uuid,
  p_spareparts jsonb
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_service services%rowtype;
  v_item record;
  v_name text;
  v_stock numeric;
begin
  if not is_org_member(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if jsonb_typeof(p_spareparts) <> 'array' then raise exception 'Daftar sparepart tidak valid'; end if;

  select * into v_service from services
    where id = p_service_id and org_id = p_org_id
    for update;
  if not found then raise exception 'Service not found'; end if;
  if not can_use_outlet(p_org_id, v_service.outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;
  if v_service.status = 'batal' then
    raise exception 'Tiket yang dibatalkan tidak bisa diubah sparepartnya';
  end if;
  -- 0093: tiket Lunas sudah dibayar — menambah part/modal di sana mengubah
  -- profit tiket yang sudah ditutup, jadi hanya owner/admin (koreksi).
  if v_service.status = 'lunas' and not is_org_manager(p_org_id) then
    raise exception 'Tiket sudah Lunas: hanya owner/admin yang bisa mengubah sparepartnya';
  end if;

  for v_item in
    with held_old as (
      select (sp->>'itemId')::uuid as item_id, sum((sp->>'qty')::numeric) as qty
      from jsonb_array_elements(coalesce(v_service.spareparts, '[]'::jsonb)) sp
      where coalesce((sp->>'deducted')::boolean, false)
        and coalesce(sp->>'kind', '') <> 'manual'
        and coalesce(sp->>'itemId', '') <> ''
      group by 1
    ),
    held_new as (
      select (sp->>'itemId')::uuid as item_id, sum((sp->>'qty')::numeric) as qty
      from jsonb_array_elements(p_spareparts) sp
      where coalesce((sp->>'deducted')::boolean, false)
        and coalesce(sp->>'kind', '') <> 'manual'
        and coalesce(sp->>'itemId', '') <> ''
      group by 1
    )
    select coalesce(o.item_id, n.item_id) as item_id,
           coalesce(o.qty, 0) - coalesce(n.qty, 0) as delta
    from held_old o
    full join held_new n on n.item_id = o.item_id
    where coalesce(o.qty, 0) <> coalesce(n.qty, 0)
    order by 1
  loop
    if v_service.status = 'lunas' and v_item.delta > 0 then
      raise exception 'Tiket sudah Lunas: sparepart yang terpasang tidak bisa dikembalikan ke stok';
    end if;
    update inventory_items
      set stock = stock + v_item.delta, updated_at = now()
      where id = v_item.item_id and org_id = p_org_id
        and stock + v_item.delta >= 0;
    if not found then
      select name, stock into v_name, v_stock
        from inventory_items where id = v_item.item_id and org_id = p_org_id;
      -- Barang sudah dihapus dari inventori: stok yang dikembalikan tak punya
      -- tujuan, jadi dilewati — baris sparepart di tiket tetap bisa dihapus.
      continue when v_name is null and v_item.delta > 0;
      if v_name is null then raise exception 'Item inventory tidak ditemukan'; end if;
      raise exception 'Stok % tinggal %, diminta %', v_name, v_stock, -v_item.delta;
    end if;
  end loop;

  perform set_config('fixmaster.parts_rpc', 'on', true);
  update services
    set spareparts = p_spareparts, updated_at = now()
    where id = p_service_id and org_id = p_org_id;
end;
$$;

create or replace function adjust_inventory_stock(
  p_org_id uuid,
  p_item_id uuid,
  p_delta integer
) returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_stock integer;
  v_name text;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;

  update inventory_items
    set stock = stock + coalesce(p_delta, 0), updated_at = now()
    where id = p_item_id and org_id = p_org_id and stock + coalesce(p_delta, 0) >= 0
    returning stock into v_stock;
  if not found then
    if not exists (select 1 from inventory_items where id = p_item_id and org_id = p_org_id) then
      raise exception 'Item inventory tidak ditemukan';
    end if;
    select name, stock into v_name, v_stock from inventory_items where id = p_item_id and org_id = p_org_id;
    raise exception 'Stok % tinggal %, perubahan % membuatnya negatif', v_name, v_stock, coalesce(p_delta, 0);
  end if;
  return v_stock;
end;
$$;
