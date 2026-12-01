-- 0114 (Nuara L-77): halaman lacak. Isi publik disaring di server, masa aktif link, kelengkapan, rute.
--
-- Keputusan Pemilik P18.8, P18.11, P27 (PRD F-04, AFD F-04). Sebelum migrasi ini kedua RPC publik
-- (`track_service`, `track_service_by_code`) mengirim riwayat tiket MENTAH ke browser siapa pun yang
-- memegang link: nama staf (`byName`), jumlah DP yang dikembalikan (`refund`), alasan batal dan catatan
-- penanganan teknisi (`note`). Halaman memang tidak menampilkan sebagian dari itu, tetapi
-- datanya ikut terkirim, dan PRD F-04.3 melarangnya. Sekarang keduanya memakai SATU fungsi pembentuk
-- hasil, `track_public_row`, supaya nota lama (`/track?org=&no=`) dan link kode tidak bisa berbeda.
--
--   A. Riwayat publik hanya `{status, at}` (+ `note` HANYA bila penanda ambil/batal-ambil, supaya klien
--      tetap bisa membedakan Diambil/Dikembalikan; + `terms` pada entri yang membawanya). Entri
--      `edit` selain penanda ambil dibuang: bagi pelanggan ia hanya baris "Diperbarui" tanpa isi.
--   B. Masa aktif link (G-24, P18.11, P27.3), dihitung dengan tanggal WIB, hari terakhir masih aktif:
--        - belum Diambil dan bukan Dibatalkan: aktif;
--        - Diambil: aktif sampai 30 hari setelah yang lebih akhir antara garansi terpanjang (jasa,
--          sparepart, garansi tiap part) dan hari Diambil;
--        - Dibatalkan (juga yang sudah Dikembalikan): aktif sampai 30 hari setelah Dibatalkan.
--   C. Tiket di luar masa aktif, tiket terhapus, kode tak terdaftar, dan kode salah bentuk dijawab SAMA:
--      satu baris `active = false` berisi nama dan nomor WA toko saja (tombol "Chat WhatsApp" di halaman),
--      tanpa data tiket. Toko = satu-satunya organisasi (0105); bila ada lebih dari satu, nol baris.
--   D. Kolom baru: `accessories` (kelengkapan dititipkan), `org_privacy_notice` (teks privasi dari
--      Pengaturan, L-70), `org_lat`/`org_lng` (titik workshop untuk tombol Rute: outlet tiket bila punya
--      titik, selain itu outlet utama, selain itu outlet mana pun yang punya titik).
--   E. Yang TETAP tidak keluar: nama dan nomor pelanggan, kata sandi/pola, kondisi fisik, diagnosa,
--      estimasi, biaya, pembayaran, nama staf.
--
-- Perubahan perilaku kecil: `track_service` (alamat nomor) kini juga menolak tiket yang sudah dihapus
-- (`deleted_at`), seperti `track_service_by_code` sejak 0100.
--
-- Bentuk hasil berubah (kolom baru), jadi fungsi dihapus lalu dibuat ulang dan hak akses dipulihkan di
-- akhir berkas. Klien lama membaca kolom lamanya saja, tetapi untuk baris `active = false` ia akan
-- menampilkan tiket kosong: terapkan migrasi ini bersama klien L-77. Idempoten.

drop function if exists track_service(uuid, text);
drop function if exists track_service_by_code(text);
drop function if exists track_public_row(uuid, uuid);

-- ---------- pembentuk hasil bersama ----------
create function track_public_row(p_org_id uuid, p_service_id uuid)
returns table (
  service_no text,
  device text,
  category text,
  status service_status,
  org_name text,
  org_phone text,
  org_address text,
  org_logo_url text,
  org_public_note text,
  warranty_service_until date,
  warranty_parts_until date,
  part_warranties jsonb,
  picked_up boolean,
  public_history jsonb,
  active boolean,
  accessories text,
  org_privacy_notice text,
  org_lat double precision,
  org_lng double precision
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  s services%rowtype;
  o organizations%rowtype;
  v_found boolean := false;
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_active boolean := false;
  v_batal timestamptz;
  v_taken date;
  v_wend date;
  v_parts jsonb;
  v_lat double precision;
  v_lng double precision;
begin
  if p_service_id is not null then
    select * into s from services x
     where x.id = p_service_id and x.org_id = p_org_id and x.deleted_at is null;
    v_found := found;
  end if;

  if v_found then
    select * into o from organizations x where x.id = s.org_id;
  elsif (select count(*) from organizations) = 1 then
    select * into o from organizations limit 1;
  else
    return;
  end if;

  if v_found then
    if s.status = 'batal' then
      select max((h ->> 'at')::timestamptz) into v_batal
        from jsonb_array_elements(coalesce(s.history, '[]'::jsonb)) h
       where h ->> 'status' = 'batal';
      v_active := v_today <= ((coalesce(v_batal, s.updated_at) at time zone 'Asia/Jakarta')::date + 30);
    elsif not coalesce(s.picked_up, false) then
      v_active := true;
    else
      v_taken := (coalesce(s.picked_up_at, s.updated_at) at time zone 'Asia/Jakarta')::date;
      select max(w.d) into v_wend
        from (
          select s.warranty_service_until as d
          union all
          select s.warranty_parts_until
          union all
          select substring(sp ->> 'warrantyUntil' from '^\d{4}-\d{2}-\d{2}')::date
            from jsonb_array_elements(
              case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
            ) sp
        ) w;
      v_active := v_today <= greatest(v_taken, coalesce(v_wend, v_taken)) + 30;
    end if;
  end if;

  if not v_active then
    return query select
      null::text, null::text, null::text, null::service_status,
      o.name, o.phone, null::text, null::text, null::text,
      null::date, null::date, null::jsonb, null::boolean, null::jsonb,
      false, null::text, null::text, null::double precision, null::double precision;
    return;
  end if;

  v_parts := coalesce(
    (select jsonb_agg(jsonb_build_object('name', sp ->> 'name', 'until', sp ->> 'warrantyUntil'))
       from jsonb_array_elements(
         case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
       ) sp
      where sp ? 'warrantyDays'),
    '[]'::jsonb
  );

  select ol.lat, ol.lng into v_lat, v_lng
    from outlets ol
   where ol.org_id = s.org_id and ol.deleted_at is null
     and ol.lat is not null and ol.lng is not null
   order by (ol.id = s.outlet_id) desc, coalesce(ol.is_primary, false) desc, ol.created_at
   limit 1;

  return query select
    s.service_no,
    s.device,
    s.category,
    s.status,
    o.name,
    o.phone,
    o.address,
    o.logo_data_url,
    (o.settings ->> 'publicNote'),
    s.warranty_service_until,
    s.warranty_parts_until,
    v_parts,
    s.picked_up,
    coalesce(
      (select jsonb_agg(
                jsonb_strip_nulls(jsonb_build_object(
                  'status', h.e ->> 'status',
                  'at', h.e ->> 'at',
                  'note', case when h.e ->> 'note' in ('Barang diambil pelanggan', 'Tanda ambil dibatalkan')
                               then h.e ->> 'note' end
                ))
                || case when h.e ? 'terms' then jsonb_build_object('terms', h.e -> 'terms') else '{}'::jsonb end
                order by h.n)
         from jsonb_array_elements(coalesce(s.history, '[]'::jsonb)) with ordinality as h(e, n)
        where coalesce((h.e ->> 'internal')::boolean, false) = false
          and h.e ->> 'status' is not null
          and (h.e ->> 'status' <> 'edit'
               or h.e ->> 'note' in ('Barang diambil pelanggan', 'Tanda ambil dibatalkan'))),
      '[]'::jsonb
    ),
    true,
    s.accessories,
    nullif(btrim(o.settings ->> 'privacyNotice'), ''),
    v_lat,
    v_lng;
end;
$$;
-- Hanya dipanggil dua RPC publik di bawah (security definer, jalan sebagai pemiliknya).
revoke all on function track_public_row(uuid, uuid) from public, anon, authenticated;

-- ---------- RPC publik: alamat nomor (nota dan pesan WA lama) ----------
create function track_service(p_org_id uuid, p_service_no text)
returns table (
  service_no text,
  device text,
  category text,
  status service_status,
  org_name text,
  org_phone text,
  org_address text,
  org_logo_url text,
  org_public_note text,
  warranty_service_until date,
  warranty_parts_until date,
  part_warranties jsonb,
  picked_up boolean,
  public_history jsonb,
  active boolean,
  accessories text,
  org_privacy_notice text,
  org_lat double precision,
  org_lng double precision
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_sid uuid;
begin
  if not check_rate_limit('track:' || p_org_id::text, 60, 60) then
    return; -- over the limit -> return no rows (graceful, no error leak)
  end if;

  select s.id into v_sid
    from services s
   where s.org_id = p_org_id
     and lower(s.service_no) = lower(p_service_no)
     and s.deleted_at is null
   limit 1;
  if v_sid is null then
    return;
  end if;

  return query select * from track_public_row(p_org_id, v_sid);
end;
$$;
revoke all on function track_service(uuid, text) from public;
grant execute on function track_service(uuid, text) to anon, authenticated;

-- ---------- RPC publik: kode lacak ----------
create function track_service_by_code(p_code text)
returns table (
  service_no text,
  device text,
  category text,
  status service_status,
  org_name text,
  org_phone text,
  org_address text,
  org_logo_url text,
  org_public_note text,
  warranty_service_until date,
  warranty_parts_until date,
  part_warranties jsonb,
  picked_up boolean,
  public_history jsonb,
  active boolean,
  accessories text,
  org_privacy_notice text,
  org_lat double precision,
  org_lng double precision
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := translate(
    upper(regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g')),
    'ILO',
    '110'
  );
  v_headers json;
  v_ip text;
  v_sid uuid;
  v_org uuid;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(btrim(coalesce(
    v_headers ->> 'cf-connecting-ip',
    split_part(v_headers ->> 'x-forwarded-for', ',', 1)
  )), '');
  if v_ip is not null
     and not check_rate_limit('trackcode:' || (hashtext(v_ip) & 4095)::text, 30, 60) then
    raise exception 'rate_limited'
      using errcode = 'PT429',
            hint = 'Terlalu banyak permintaan lacak dari jaringan ini. Coba lagi dalam satu menit.';
  end if;

  -- Kode salah bentuk, tak terdaftar, terhapus, dan kedaluwarsa: jawabannya sama (track_public_row).
  if v_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$' then
    select st.service_id, st.org_id into v_sid, v_org
      from service_tracking st
     where st.track_code = v_code;
  end if;

  return query select * from track_public_row(v_org, v_sid);
end;
$$;
revoke all on function track_service_by_code(text) from public;
grant execute on function track_service_by_code(text) to anon, authenticated;
