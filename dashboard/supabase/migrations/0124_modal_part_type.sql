-- 0124: jenis part pada pembelian luar (Nuara L-102, wawancara P49, PRD F-09.10).
--
-- Baris pembelian luar (kind 'manual') di `services.spareparts` boleh membawa kunci `partType`
-- ("LCD", "Baterai"): bahan Laporan "Part terpakai di servis" supaya "Beli LCD" dan "LCD" terhitung
-- satu jenis. Kunci opsional di JSONB, tanpa kolom tabel dan tanpa mengubah baris yang sudah ada.
--
-- Dua fungsi mendapat satu parameter, jadi tanda tangannya berubah. Versi lama DIBUANG lebih dulu:
-- bila dibiarkan, pemanggilan bernama dengan lima argumen cocok dengan dua fungsi sekaligus dan
-- ditolak "function is not unique". Versi baru memberi nilai awal pada parameter barunya, jadi
-- bundel lama (tanpa `p_part_type`) tetap jalan:
--   add_service_modal    p_part_type default ''   : kosong = baris tanpa jenis ("Belum digolongkan").
--   update_service_modal p_part_type default null : null = jenis yang sudah ada DIPERTAHANKAN;
--                                                   '' = jenis dihapus; selain itu = jenis baru.
-- Isian dirapikan di server (spasi berulang jadi satu, paling banyak 60 huruf). Wajib-tidaknya jenis
-- hanya ditegakkan form (P49.2): bundel lama tak punya kolomnya, dan baris lama sah tanpa jenis.
--
-- Isi kedua fungsi disalin dari 0117 (definisi terakhir) dengan tiga penyisipan di atas; selain itu
-- tak berubah. Hak akses dipasang ulang karena fungsinya dibuat baru. Idempoten.

drop function if exists add_service_modal(uuid, uuid, text, numeric, uuid);
drop function if exists update_service_modal(uuid, uuid, uuid, text, numeric, uuid);

create or replace function add_service_modal(
  p_org_id uuid,
  p_service_id uuid,
  p_name text,
  p_amount numeric,
  p_wallet_id uuid,
  p_part_type text default ''
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
set timezone = 'Asia/Jakarta'
as $$
declare
  v_svc services%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_part text := left(btrim(regexp_replace(coalesce(p_part_type, ''), '\s+', ' ', 'g')), 60);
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
          'deducted', false, 'kind', 'manual', 'expenseId', v_id, 'walletId', p_wallet_id)
          || case when v_part <> '' then jsonb_build_object('partType', v_part) else '{}'::jsonb end),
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
  p_wallet_id uuid,
  p_part_type text default null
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
  v_part text := left(btrim(regexp_replace(coalesce(p_part_type, ''), '\s+', ' ', 'g')), 60);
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
                 then (case when p_part_type is null then sp
                            when v_part = '' then sp - 'partType'
                            else sp || jsonb_build_object('partType', v_part) end)
                      || jsonb_build_object('name', v_name, 'costPrice', p_amount, 'walletId', p_wallet_id)
                 else sp end
            order by i)
          from jsonb_array_elements(v_svc.spareparts) with ordinality as t(sp, i)
        ),
        updated_at = now()
    where id = p_service_id;
end;
$$;

revoke all on function add_service_modal(uuid, uuid, text, numeric, uuid, text) from public, anon;
revoke all on function update_service_modal(uuid, uuid, uuid, text, numeric, uuid, text) from public, anon;
grant execute on function add_service_modal(uuid, uuid, text, numeric, uuid, text) to authenticated;
grant execute on function update_service_modal(uuid, uuid, uuid, text, numeric, uuid, text) to authenticated;
