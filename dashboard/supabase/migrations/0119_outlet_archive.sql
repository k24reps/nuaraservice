-- 0119 (Nuara L-84): arsipkan cabang.
--
-- Keputusan Pemilik 2026-12-04: cabang yang sudah punya riwayat tidak dihapus, tetapi diarsipkan.
-- Cabang arsip tidak muncul di pilihan transaksi, tetapi tiket, kas, dan laporan lamanya tetap terbaca.
-- Menghapus permanen tetap hanya untuk cabang yang belum pernah dipakai (0077).
--
--   A. Kolom `outlets.archived_at` (null = aktif).
--   B. RPC `set_outlet_archived(p_outlet_id, p_archived)`: hanya Pemilik. Ditolak untuk cabang utama,
--      untuk cabang yang masih punya tiket terbuka (selain Lunas dan Batal), dan untuk cabang yang
--      dompetnya masih bersaldo. Pemulihan (p_archived = false) hanya Pemilik.
--   C. Penjaga: `archived_at` tidak bisa diubah langsung lewat REST, hanya lewat RPC di atas.
--   D. Penjaga INSERT: klien tidak bisa membuat tiket, penjualan, pemasukan, pengeluaran, absensi,
--      atau PO baru di cabang arsip. Upsert baris yang sudah ada dilewati (aturan AGENTS 4), dan fungsi
--      server (pemulihan cadangan) tidak ikut dibatasi.

alter table outlets add column if not exists archived_at timestamptz;

-- ---------- B. RPC ----------
create or replace function set_outlet_archived(p_outlet_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_name text;
  v_primary boolean;
  v_open int;
  v_wallets int;
begin
  select org_id, name, coalesce(is_primary, false) into v_org, v_name, v_primary
    from outlets where id = p_outlet_id;
  if v_org is null then
    raise exception 'Cabang tidak ditemukan.' using errcode = 'P0001';
  end if;
  if not is_org_owner(v_org) then
    raise exception 'Hanya Pemilik yang bisa mengarsipkan cabang.' using errcode = 'P0001';
  end if;

  if p_archived then
    if v_primary then
      raise exception 'Cabang utama tidak bisa diarsipkan. Tetapkan cabang lain sebagai utama dulu.' using errcode = 'P0001';
    end if;
    select count(*) into v_open from services
      where outlet_id = p_outlet_id and status not in ('lunas', 'batal') and deleted_at is null;
    if v_open > 0 then
      raise exception 'Cabang "%" masih punya % tiket yang belum selesai.', v_name, v_open using errcode = 'P0001';
    end if;
    select count(*) into v_wallets from wallets
      where outlet_id = p_outlet_id and coalesce(balance, 0) <> 0 and deleted_at is null;
    if v_wallets > 0 then
      raise exception 'Cabang "%" masih punya % akun kas bersaldo. Pindahkan saldonya dulu.', v_name, v_wallets using errcode = 'P0001';
    end if;
  end if;

  update outlets
     set archived_at = case when p_archived then now() else null end,
         updated_at = now()
   where id = p_outlet_id;
end;
$$;

revoke execute on function set_outlet_archived(uuid, boolean) from public, anon;
grant execute on function set_outlet_archived(uuid, boolean) to authenticated;

-- ---------- C. archived_at hanya lewat RPC ----------
create or replace function outlets_guard_archive()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    new.archived_at := null;
  elsif new.archived_at is distinct from old.archived_at then
    new.archived_at := old.archived_at;
  end if;
  return new;
end;
$$;

drop trigger if exists outlets_guard_archive on outlets;
create trigger outlets_guard_archive
  before insert or update on outlets
  for each row execute function outlets_guard_archive();

-- ---------- D. tidak ada transaksi baru di cabang arsip ----------
create or replace function block_archived_outlet_insert()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_oid uuid := (to_jsonb(new) ->> 'outlet_id')::uuid;
  v_exists boolean;
begin
  if current_user <> 'authenticated' or v_oid is null then return new; end if;
  if not exists (select 1 from outlets where id = v_oid and archived_at is not null) then
    return new;
  end if;
  execute format('select exists (select 1 from %I where id = $1)', tg_table_name)
    into v_exists using (to_jsonb(new) ->> 'id')::uuid;
  if v_exists then return new; end if;
  raise exception 'Cabang ini sudah diarsipkan dan tidak bisa dipakai untuk data baru.' using errcode = 'P0001';
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['services', 'sales', 'incomes', 'expenses', 'attendance', 'purchase_orders'] loop
    execute format('drop trigger if exists block_archived_outlet_insert on %I', t);
    execute format('create trigger block_archived_outlet_insert before insert on %I
                    for each row execute function block_archived_outlet_insert()', t);
  end loop;
end $$;
