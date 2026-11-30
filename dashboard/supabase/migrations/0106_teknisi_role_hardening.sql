-- 0106 — Peran Teknisi (`karyawan`) ditegakkan di database (Nuara L-71b).
--
-- Keputusan Pemilik P18.3 dan P19: Teknisi tidak membuat tiket, tidak menerima
-- nomor WA pelanggan, dan mengubah HANYA tiket yang ditugaskan kepadanya. L-71
-- baru menyembunyikannya di layar; di sini server ikut menolak.
--
--   A. Nomor WA pelanggan pindah ke tabel khusus `service_contacts` yang hanya
--      terbaca Admin dan Pemilik (pola `service_secrets`, 0094). Klien tetap
--      menulis ke `services.customer_phone`; trigger memindahkannya dan
--      mengosongkan kolom itu, jadi kolom tak pernah berisi nomor lagi dan tak
--      ikut respons API, realtime, atau pencarian Teknisi. Pembaca memakai
--      sematan `service_contacts(phone)`: bagi Teknisi hasilnya kosong.
--   B. Teknisi tidak bisa membuat tiket (termasuk klaim garansi) dan tidak bisa
--      mengubah tiket yang bukan miliknya, juga lewat RPC definer (yang tetap
--      membawa JWT pemanggil). Pesan mengikuti AFD F-02.
--   C. `customers` hanya untuk Admin dan Pemilik (menyimpan nama + nomor).
--   D. Setelan toko (`organizations` UPDATE) hanya Pemilik; sebelumnya Admin
--      bisa menulisnya lewat API walau menu Pengaturan hanya untuk Pemilik
--      (temuan L-70).
--
-- Idempoten. Tidak menghapus kolom apa pun (expand-only).

-- ---------- A. service_contacts ----------
create table if not exists service_contacts (
  -- Deferrable: trigger BEFORE INSERT pada services menulis baris ini sebelum
  -- baris tiketnya sendiri ada; kunci asing diperiksa saat transaksi selesai.
  service_id uuid primary key references services(id) on delete cascade deferrable initially deferred,
  org_id uuid not null references organizations(id) on delete cascade,
  phone text not null default ''
);
create index if not exists idx_service_contacts_org on service_contacts (org_id);

alter table service_contacts enable row level security;
revoke all on table service_contacts from anon;
-- Klien tidak pernah menulis langsung: hanya trigger (definer) di bawah.
revoke insert, update, delete on table service_contacts from authenticated;

drop policy if exists service_contacts_select on service_contacts;
create policy service_contacts_select on service_contacts
  for select using (is_org_manager(org_id));

-- Data lama: salin nomor ke tabel baru, lalu kosongkan kolomnya. Trigger
-- pengguna dimatikan sebentar supaya penjaga riwayat/status tidak ikut jalan
-- untuk pembaruan massal ini (dan trigger baru belum ada).
insert into service_contacts (service_id, org_id, phone)
  select id, org_id, customer_phone from services
  where coalesce(customer_phone, '') <> ''
  on conflict (service_id) do nothing;

alter table services disable trigger user;
update services set customer_phone = '' where coalesce(customer_phone, '') <> '';
alter table services enable trigger user;

-- Nomor yang ditulis klien dipindahkan; kolomnya selalu kosong sesudahnya.
create or replace function services_move_phone()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Klaim garansi dibuat RPC yang menyalin `customer_phone` tiket asli, yang
  -- kini kosong: nomor klaim diambil dari tabel khusus.
  if tg_op = 'INSERT' and new.warranty_claim_of is not null and coalesce(new.customer_phone, '') = '' then
    insert into service_contacts (service_id, org_id, phone)
      select new.id, new.org_id, c.phone from service_contacts c
      where c.service_id = new.warranty_claim_of and c.phone <> ''
      on conflict (service_id) do nothing;
    new.customer_phone := '';
    return new;
  end if;

  if coalesce(new.customer_phone, '') = '' then
    new.customer_phone := '';
    return new;
  end if;

  -- Pemanggil klien (JWT) selain Admin/Pemilik tidak boleh mengisi nomor.
  -- service_role, migrasi, dan cron (tanpa JWT) lolos.
  if auth.uid() is not null and not is_org_manager(new.org_id) then
    raise exception 'Hanya Admin atau Pemilik yang bisa mengisi nomor WA pelanggan';
  end if;

  insert into service_contacts (service_id, org_id, phone)
    values (new.id, new.org_id, new.customer_phone)
    on conflict (service_id) do update set phone = excluded.phone;
  new.customer_phone := '';
  return new;
end;
$$;

drop trigger if exists services_move_phone on services;
create trigger services_move_phone
  before insert or update of customer_phone on services
  for each row execute function services_move_phone();

-- ---------- B. Teknisi: bukan pembuat tiket, bukan pengubah tiket orang lain ----------
create or replace function services_guard_staff()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  -- Tanpa JWT (service_role, migrasi, cron) dan Admin/Pemilik: tak dibatasi.
  -- Sengaja TIDAK memeriksa current_user: RPC definer yang memanggil UPDATE
  -- atas nama Teknisi tetap membawa JWT-nya dan harus ikut dijaga.
  if auth.uid() is null or is_org_manager(new.org_id) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Upsert ke baris yang sudah ada melewati trigger INSERT lebih dulu, lalu
    -- jatuh ke UPDATE (dijaga di bawah): hanya baris yang benar-benar baru ditolak.
    if exists (select 1 from services where id = new.id) then
      return new;
    end if;
    raise exception 'Hanya Admin atau Pemilik yang bisa membuat tiket';
  end if;

  if old.technician_id is null and coalesce(btrim(old.technician_name), '') = '' then
    raise exception 'Tiket ini belum ditugaskan ke teknisi.';
  end if;
  if not is_self_membership(old.technician_id, old.org_id) then
    select coalesce(nullif(btrim(old.technician_name), ''), m.name, 'teknisi lain')
      into v_name
      from (select 1) x
      left join memberships m on m.id = old.technician_id;
    raise exception 'Tiket ini ditugaskan ke %.', v_name;
  end if;

  if new.technician_id is distinct from old.technician_id
     or new.technician_name is distinct from old.technician_name then
    raise exception 'Hanya Admin atau Pemilik yang bisa menugaskan teknisi';
  end if;
  if new.customer_id is distinct from old.customer_id
     or new.customer_name is distinct from old.customer_name then
    raise exception 'Hanya Admin atau Pemilik yang bisa mengubah data pelanggan';
  end if;
  return new;
end;
$$;

drop trigger if exists services_guard_staff_ins on services;
create trigger services_guard_staff_ins
  before insert on services
  for each row execute function services_guard_staff();

drop trigger if exists services_guard_staff on services;
create trigger services_guard_staff
  before update on services
  for each row execute function services_guard_staff();

-- Sinkron nama + nomor pelanggan ke tiketnya: kini hanya Admin/Pemilik (yang
-- bisa membaca `customers`), dan nomor lewat tabel khusus. Hanya tiket yang
-- nomornya benar-benar berbeda yang disentuh, supaya tiket tak ikut diperbarui
-- tiap kali pelanggan disimpan.
create or replace function sync_customer_to_services(p_org_id uuid, p_customer_id uuid)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_phone text;
  v_count integer;
begin
  if not is_org_manager(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  select name, coalesce(phone, '') into v_name, v_phone
    from customers where id = p_customer_id and org_id = p_org_id;
  if v_name is null then raise exception 'Pelanggan tidak ditemukan'; end if;

  update services
    set customer_name = v_name,
        customer_phone = v_phone,
        updated_at = now()
    where org_id = p_org_id and customer_id = p_customer_id
      and (customer_name is distinct from v_name
           or (v_phone <> '' and not exists (
                 select 1 from service_contacts c
                 where c.service_id = services.id and c.phone = v_phone)));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function sync_customer_to_services(uuid, uuid) to authenticated;

-- ---------- C. customers: Admin dan Pemilik saja ----------
drop policy if exists customers_select on customers;
create policy customers_select on customers
  for select using (is_org_manager(org_id));

drop policy if exists customers_ins on customers;
create policy customers_ins on customers for insert
  with check (is_org_manager(org_id) and is_org_active(org_id));

drop policy if exists customers_upd on customers;
create policy customers_upd on customers for update
  using (is_org_manager(org_id) and is_org_active(org_id))
  with check (is_org_manager(org_id) and is_org_active(org_id));

-- ---------- D. setelan toko: Pemilik saja ----------
drop policy if exists org_update on organizations;
create policy org_update on organizations
  for update using (is_org_owner(id));
