-- Satu toko sungguhan lewat RPC aplikasi (Nuara hanya mengizinkan satu, 0105),
-- dengan staf dan tiket berisi nomor WA. Dijalankan SEBELUM migrasi target,
-- jadi tiket-tiket ini adalah "data lama" yang harus selamat dari migrasi.
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'owner@example.com'),
  ('22222222-2222-4222-8222-222222222222', 'admin@example.com'),
  ('33333333-3333-4333-8333-333333333333', 'rizal@example.com'),
  ('44444444-4444-4444-8444-444444444444', 'dimas@example.com');
begin;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select create_organization('Nuara Service', 'Pemilik Uji');
commit;

insert into memberships (id, org_id, user_id, name, role, active)
select m.id, o.id, m.uid, m.name, m.role::role_type, true
from organizations o,
  (values
    ('a0000000-0000-4000-8000-000000000002'::uuid, '22222222-2222-4222-8222-222222222222'::uuid, 'Sari Dewi', 'admin'),
    ('a0000000-0000-4000-8000-000000000003'::uuid, '33333333-3333-4333-8333-333333333333'::uuid, 'Rizal Pratama', 'karyawan'),
    ('a0000000-0000-4000-8000-000000000004'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'Dimas Teknisi', 'karyawan')
  ) as m(id, uid, name, role);

-- Tiket lama (dibuat tanpa 0106): milik Rizal, milik Sari (admin), belum ditugaskan.
insert into customers (id, org_id, name, phone)
select 'c0000000-0000-4000-8000-000000000001', id, 'Budi Santoso', '081234567890' from organizations;
insert into services (id, org_id, service_no, customer_id, customer_name, customer_phone, device, status, technician_id, technician_name)
select t.id, o.id, t.no, 'c0000000-0000-4000-8000-000000000001', 'Budi Santoso', t.phone, t.device, 'pengerjaan', t.tech, t.techname
from organizations o,
  (values
    ('50000000-0000-4000-8000-000000000001'::uuid, 'NS-0001', '081234567890', 'HP Samsung A54', 'a0000000-0000-4000-8000-000000000003'::uuid, 'Rizal Pratama'),
    ('50000000-0000-4000-8000-000000000002'::uuid, 'NS-0002', '081298765432', 'Laptop Bu Rina', 'a0000000-0000-4000-8000-000000000002'::uuid, 'Sari Dewi'),
    ('50000000-0000-4000-8000-000000000003'::uuid, 'NS-0003', '081377788899', 'Printer Epson L3110', null::uuid, '')
  ) as t(id, no, phone, device, tech, techname);
select count(*) as tiket_lama from services;
