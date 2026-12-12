-- Menyusun berkas Backup tiruan dari isi basis uji, dengan bentuk entitas camelCase seperti
-- `BackupFile` (src/lib/business/backup.ts). Hanya kunci yang dibaca alat data-lama; sengaja menyertakan
-- nama dan nomor WA pelanggan supaya uji bisa membuktikan keduanya TIDAK ikut ke hasil.
-- Dipakai: psql -At -f buat-backup-tiruan.sql > backup.json
select jsonb_pretty(jsonb_build_object(
  'app', 'fixmaster',
  'version', 1,
  'exportedAt', '2026-12-12T01:00:00.000Z',
  'orgId', (select id from organizations limit 1),
  'organization', (select jsonb_build_object('id', id, 'name', name, 'settings', coalesce(settings, '{}'::jsonb)) from organizations limit 1),
  'collections', jsonb_build_object(
    'services', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'serviceNo', service_no, 'category', category, 'device', device, 'complaint', complaint,
        'brand', brand, 'damageTypes', damage_types, 'status', status, 'finalCost', final_cost,
        'downPayment', down_payment, 'warrantyClaimOf', warranty_claim_of, 'spareparts', spareparts,
        'history', history, 'customerName', 'Rahasia Pelanggan', 'customerPhone', '081200000000',
        'createdAt', created_at, 'deletedAt', deleted_at) order by service_no), '[]'::jsonb)
      from services),
    'inventory', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'category', category, 'sku', sku, 'stock', stock, 'minStock', min_stock,
        'costPrice', cost_price, 'sellPrice', sell_price, 'deletedAt', deleted_at) order by sku), '[]'::jsonb)
      from inventory_items)
  )
));
