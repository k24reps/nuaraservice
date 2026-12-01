-- 0110 — Diskon servis (Nuara L-74).
--
-- Keputusan Pemilik P18.2 dan P23 (PRD F-07.2, F-07.3, AFD F-07):
--   - Admin atau Pemilik memberi diskon selama tahap Selesai, setelah biaya final
--     ada, tanpa alasan, tercatat siapa dan kapan.
--   - Diskon tidak boleh melebihi sisa tagihan (biaya final dikurangi DP): tak ada
--     kelebihan bayar baru.
--   - Tagihan = biaya final - diskon. Sisa, pelunasan, piutang, laba, nilai tiket
--     Lunas, papan teknisi, dan total belanja pelanggan memakai tagihan itu.
--   - Dikunci begitu tiket Lunas; mundur dari Selesai (0108) menghapusnya.
--
-- Fungsi yang ditulis ulang di sini membawa isi versi terakhirnya (settle_service
-- 0062, service_summary 0109, service_receivables 0074, category_profit 0093,
-- customer_service_stats 0069) dengan satu perubahan: tagihan setelah diskon.
-- CREATE OR REPLACE membuang pengaturan hasil ALTER FUNCTION, jadi zona waktu
-- settle_service dipasang ulang. Idempoten.

alter table services
  add column if not exists discount numeric(14,2) not null default 0,
  add column if not exists discount_by uuid references memberships(id) on delete set null,
  add column if not exists discount_by_name text not null default '',
  add column if not exists discount_at timestamptz;

alter table services drop constraint if exists services_discount_nonneg;
alter table services add constraint services_discount_nonneg check (discount >= 0);

-- ---------- penjaga diskon ----------
-- Namanya berawalan services_validate_ supaya jalan SESUDAH services_guard_integrity
-- (urutan trigger = abjad), yang sudah memaksa down_payment tak berubah dari klien.
-- Tanpa JWT (service_role, migrasi): tak dibatasi.
create or replace function services_validate_discount()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_name text;
  v_limit numeric;
begin
  if auth.uid() is null then
    return new;
  end if;

  -- Mundur dari Selesai (0108): diskon dihapus, biaya final bisa berubah lagi.
  if old.status = 'selesai' and service_is_step_back(old.status::text, new.status::text) then
    new.discount := 0;
    new.discount_by := null;
    new.discount_by_name := '';
    new.discount_at := null;
    return new;
  end if;

  if new.discount is distinct from old.discount then
    if old.status <> 'selesai' or new.status <> 'selesai' then
      raise exception 'Diskon hanya bisa diisi saat tiket Selesai.';
    end if;
    if not is_org_manager(new.org_id) then
      raise exception 'Hanya Admin atau Pemilik yang bisa memberi diskon.';
    end if;
    if new.discount > 0 and coalesce(new.final_cost, 0) <= 0 then
      raise exception 'Isi biaya final dulu sebelum memberi diskon.';
    end if;
    v_limit := greatest(0, coalesce(new.final_cost, 0) - coalesce(new.down_payment, 0));
    if new.discount > v_limit then
      raise exception 'Diskon melebihi sisa tagihan %.', fmt_rp(v_limit);
    end if;
    if new.discount > 0 then
      -- Stempel dari server: siapa dan kapan tidak bisa dipalsukan klien.
      select m.id, m.name into v_id, v_name
        from memberships m
       where m.user_id = auth.uid() and m.org_id = new.org_id and m.active and m.deleted_at is null
       limit 1;
      new.discount_by := v_id;
      new.discount_by_name := coalesce(v_name, '');
      new.discount_at := now();
    else
      new.discount_by := null;
      new.discount_by_name := '';
      new.discount_at := null;
    end if;
  else
    new.discount_by := old.discount_by;
    new.discount_by_name := old.discount_by_name;
    new.discount_at := old.discount_at;
    -- Biaya final berubah ketika diskon sudah ada: sisa harus tetap menampung diskon
    -- (Selesai), dan biaya final tak boleh turun di bawah diskon (koreksi biaya Lunas).
    if new.discount > 0 and new.final_cost is distinct from old.final_cost then
      if new.status = 'selesai' then
        v_limit := greatest(0, coalesce(new.final_cost, 0) - coalesce(new.down_payment, 0));
        if new.discount > v_limit then
          raise exception 'Diskon melebihi sisa tagihan %.', fmt_rp(v_limit);
        end if;
      elsif coalesce(new.final_cost, 0) < new.discount then
        raise exception 'Biaya final tidak boleh di bawah diskon %.', fmt_rp(new.discount);
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists services_validate_discount on services;
create trigger services_validate_discount
  before update on services
  for each row execute function services_validate_discount();

-- ---------- pelunasan: tagihan setelah diskon ----------
create or replace function settle_service(
  p_org_id uuid,
  p_service_id uuid,
  p_payments jsonb,
  p_history jsonb,
  p_outlet_id uuid default null,
  p_final_cost numeric default null,
  p_refund_amount numeric default null,
  p_refund_wallet_id uuid default null
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_service services%rowtype;
  v_payment jsonb;
  v_amount numeric;
  v_total numeric := 0;
  v_final numeric;
  v_due numeric;
  v_excess numeric;
  v_refund numeric := coalesce(p_refund_amount, 0);
  v_wallet_balance numeric;
  v_discount numeric;
begin
  if not is_org_member(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;

  -- Kunci baris: dua pelunasan bersamaan diantrikan; yang kedua melihat hasil yang pertama.
  select * into v_service from services
    where id = p_service_id and org_id = p_org_id
    for update;
  if not found then raise exception 'Service not found'; end if;
  if not can_use_outlet(p_org_id, v_service.outlet_id) then
    raise exception 'Outlet di luar penugasan Anda';
  end if;

  -- Hanya dari Selesai. 'lunas' diterima untuk klien lama yang menyimpan status
  -- lebih dulu, tapi pelunasan yang sudah dibukukan tidak boleh diulang.
  if v_service.status not in ('selesai', 'lunas') then
    raise exception 'Tiket harus berstatus Selesai untuk dilunasi';
  end if;
  if exists (
    select 1 from incomes
    where org_id = p_org_id and service_id = p_service_id
      and description = 'Pelunasan servis ' || v_service.service_no
  ) then
    raise exception 'Tiket ini sudah dilunasi';
  end if;
  if v_service.status = 'lunas' and p_final_cost is not null
     and p_final_cost <> coalesce(v_service.final_cost, 0) then
    raise exception 'Tiket sudah Lunas; ubah biaya lewat Koreksi Biaya';
  end if;
  if p_final_cost is not null and p_final_cost < 0 then
    raise exception 'Biaya final tidak valid';
  end if;

  -- Sisa tagihan & kelebihan DP dihitung di server, bukan dipercaya dari klien.
  v_final := coalesce(p_final_cost, v_service.final_cost, 0);
  -- Diskon (0110) mengurangi tagihan; ia tidak boleh melebihi sisa tagihan biaya final ini.
  v_discount := coalesce(v_service.discount, 0);
  if v_discount > greatest(0, v_final - coalesce(v_service.down_payment, 0)) then
    raise exception 'Diskon melebihi sisa tagihan %.', fmt_rp(greatest(0, v_final - coalesce(v_service.down_payment, 0)));
  end if;
  v_due := greatest(0, v_final - v_discount - coalesce(v_service.down_payment, 0));
  v_excess := greatest(0, coalesce(v_service.down_payment, 0) - (v_final - v_discount));

  for v_payment in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    v_amount := (v_payment->>'amount')::numeric;
    if v_amount is null or v_amount < 0 then
      raise exception 'Nominal pembayaran tidak valid';
    end if;
    v_total := v_total + v_amount;
  end loop;
  if v_total <> v_due then
    raise exception 'Total pembayaran (%) harus sama dengan sisa tagihan (%)', v_total, v_due;
  end if;

  if v_refund < 0 then raise exception 'Nominal refund tidak boleh negatif'; end if;
  if v_refund > v_excess then
    raise exception 'Refund melebihi kelebihan DP (%)', v_excess;
  end if;
  if v_refund > 0 then
    if exists (
      select 1 from expenses
      where org_id = p_org_id and description = 'Refund kelebihan DP servis ' || v_service.service_no
    ) then
      raise exception 'Refund kelebihan DP tiket ini sudah dicatat';
    end if;
    if p_refund_wallet_id is null then raise exception 'Wallet refund wajib dipilih'; end if;
    select balance into v_wallet_balance
      from wallets where id = p_refund_wallet_id and org_id = p_org_id for update;
    if v_wallet_balance is null then raise exception 'Wallet refund tidak ditemukan'; end if;
    if v_wallet_balance < v_refund then raise exception 'Saldo wallet refund tidak cukup'; end if;
  end if;

  update services
    set status = 'lunas', final_cost = v_final, history = p_history, updated_at = now()
    where id = p_service_id and org_id = p_org_id;

  for v_payment in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    v_amount := (v_payment->>'amount')::numeric;
    continue when v_amount = 0;
    update wallets
      set balance = balance + v_amount, updated_at = now()
      where id = (v_payment->>'walletId')::uuid and org_id = p_org_id;
    if not found then raise exception 'Wallet tidak ditemukan'; end if;
    insert into incomes (org_id, outlet_id, date, category, amount, wallet_id, description, service_id)
    values (p_org_id, v_service.outlet_id, current_date, 'Servis', v_amount,
            (v_payment->>'walletId')::uuid, 'Pelunasan servis ' || v_service.service_no, p_service_id);
  end loop;

  if v_refund > 0 then
    update wallets set balance = balance - v_refund, updated_at = now()
      where id = p_refund_wallet_id and org_id = p_org_id;
    insert into expenses (org_id, outlet_id, date, category, amount, wallet_id, description)
    values (p_org_id, v_service.outlet_id, current_date, 'Lainnya', v_refund,
            p_refund_wallet_id, 'Refund kelebihan DP servis ' || v_service.service_no);
  end if;
end;
$$;

alter function settle_service(uuid, uuid, jsonb, jsonb, uuid, numeric, numeric, uuid) set timezone = 'Asia/Jakarta';

-- ---------- ringkasan, piutang, laba, statistik pelanggan: tagihan setelah diskon ----------
create or replace function service_summary(
  p_org_id uuid,
  p_outlet_id uuid,
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with scoped as (
    -- Sama dengan daftar di aplikasi: cabang aktif + baris tanpa cabang.
    select * from services
    where org_id = p_org_id
      and deleted_at is null
      and (p_outlet_id is null or outlet_id = p_outlet_id or outlet_id is null)
  ),
  done as (
    select
      coalesce(s.technician_id::text, s.technician_name) as tech_key,
      s.technician_name,
      s.status,
      coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as final_cost,
      -- Selesai dikerjakan = entri riwayat Selesai/Lunas pertama.
      coalesce(
        (select min((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' in ('selesai', 'lunas')),
        s.updated_at
      ) as done_at
    from scoped s
    where s.status in ('selesai', 'lunas')
      and s.warranty_claim_of is null
      and coalesce(s.technician_name, '') <> ''
      -- Riwayat hanya bertambah lewat update, jadi tiket yang tak berubah sejak
      -- sebelum rentang pasti selesai sebelum rentang — tak perlu dibuka riwayatnya.
      and s.updated_at >= p_from
  ),
  board as (
    select
      tech_key,
      (array_agg(technician_name order by done_at desc))[1] as name,
      count(*) as completed,
      coalesce(sum(final_cost) filter (where status = 'lunas'), 0) as revenue
    from done
    where done_at >= p_from and done_at < p_to
    group by tech_key
    order by completed desc, revenue desc
    limit 5
  )
  select jsonb_build_object(
    'total', count(*),
    'unfinished', count(*) filter (where status not in ('selesai', 'lunas', 'batal')),
    'in_process', count(*) filter (where status not in ('selesai', 'lunas', 'batal', 'diterima')),
    'confirmation', count(*) filter (where status = 'konfirmasi'),
    -- Selesai atau Lunas yang belum diambil. Tiket Batal dihitung terpisah (0109).
    'awaiting_pickup', count(*) filter (
      where not coalesce(picked_up, false) and status in ('selesai', 'lunas')
    ),
    -- Dibatalkan, unit belum dikembalikan ke pelanggan.
    'cancelled_unreturned', count(*) filter (
      where not coalesce(picked_up, false) and status = 'batal'
    ),
    'done', count(*) filter (where status in ('selesai', 'lunas')),
    'lunas_value', coalesce(sum(coalesce(final_cost, 0) - coalesce(discount, 0)) filter (where status = 'lunas'), 0),
    'units_in', count(*) filter (where created_at >= p_from and created_at < p_to),
    'leaderboard', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object('key', tech_key, 'name', name, 'completed', completed, 'revenue', revenue)
          order by completed desc, revenue desc
        ),
        '[]'::jsonb
      )
      from board
    )
  )
  from scoped
  where not coalesce(archived, false);
$$;

grant execute on function service_summary(uuid, uuid, timestamptz, timestamptz) to authenticated;

create or replace function service_receivables(
  p_org_id uuid,
  p_outlet_id uuid default null
) returns table (
  service_id uuid,
  service_no text,
  customer_name text,
  outstanding numeric,
  since date
)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  select
    s.id,
    s.service_no,
    coalesce(s.customer_name, ''),
    coalesce(s.final_cost, 0) - coalesce(s.discount, 0) - coalesce(s.down_payment, 0),
    -- Umur dihitung dari tanggal SELESAI; tiket lama tanpa riwayat memakai
    -- tanggal masuk, sama seperti perhitungan di aplikasi.
    coalesce(
      (select min((h->>'at')::timestamptz)
         from jsonb_array_elements(
           case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
         ) h
        where h->>'status' = 'selesai'),
      s.created_at
    ) at time zone 'Asia/Jakarta'
  from services s
  where s.org_id = p_org_id
    and s.deleted_at is null
    and s.status = 'selesai'
    and coalesce(s.final_cost, 0) - coalesce(s.discount, 0) - coalesce(s.down_payment, 0) > 0
    and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
  order by 5 asc;
$$;

grant execute on function service_receivables(uuid, uuid) to authenticated;

create or replace function category_profit(
  p_org_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_outlet_id uuid default null
) returns table (
  category text,
  units bigint,
  revenue numeric,
  profit numeric
)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with done as (
    select
      coalesce(nullif(trim(s.category), ''), 'Lainnya') as category,
      coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as final_cost,
      -- Modal tiket = seluruh baris biaya (sparepart inventori + biaya
      -- dadakan), cermin serviceProfit() di aplikasi.
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
      ), 0) as cost,
      coalesce(
        (select min((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' in ('selesai', 'lunas')),
        s.updated_at
      ) as done_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and s.status in ('selesai', 'lunas')
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
      -- Riwayat hanya bertambah lewat update: tiket yang tak tersentuh sejak
      -- sebelum rentang pasti selesai sebelum rentang (pola sama dgn 0063).
      and s.updated_at >= p_from
  ),
  cancelled as (
    select
      coalesce(nullif(trim(s.category), ''), 'Lainnya') as category,
      greatest(0, coalesce(s.down_payment, 0) - coalesce((
        select sum(e.amount) from expenses e
         where e.org_id = s.org_id and e.deleted_at is null
           and e.description = 'Refund DP servis ' || s.service_no
      ), 0)) as kept,
      -- Hanya biaya yang tetap ditanggung: modal dadakan + part yang tidak
      -- kembali ke rak (deducted), cermin heldCost().
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
        where sp->>'kind' = 'manual' or coalesce((sp->>'deducted')::boolean, false)
      ), 0) as cost,
      coalesce(
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'batal'),
        s.updated_at
      ) as done_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and s.status = 'batal'
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
      and s.updated_at >= p_from
  ),
  ticket_rows as (
    select category, 1 as unit, final_cost as revenue, final_cost - cost as profit
      from done where done_at >= p_from and done_at < p_to
    union all
    select category, 0, kept, kept - cost
      from cancelled
     where done_at >= p_from and done_at < p_to and (kept > 0 or cost > 0)
  )
  select category, sum(unit)::bigint, sum(revenue), sum(profit)
  from ticket_rows
  group by category
  order by 4 desc;
$$;
grant execute on function category_profit(uuid, timestamptz, timestamptz, uuid) to authenticated;

create or replace function customer_service_stats(p_org_id uuid)
returns table (customer_id uuid, services bigint, paid_total numeric, categories text[])
language sql stable security invoker
set search_path = public, pg_temp
as $$
  select s.customer_id,
         count(*) filter (where s.status <> 'batal'),
         coalesce(sum(coalesce(s.final_cost, 0) - coalesce(s.discount, 0)) filter (where s.status = 'lunas'), 0),
         array_remove(array_agg(distinct nullif(trim(s.category), '')), null)
  from services s
  where s.org_id = p_org_id and s.deleted_at is null and s.customer_id is not null
  group by s.customer_id;
$$;

grant execute on function customer_service_stats(uuid) to authenticated;
