import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SERVICE_ALL_COLUMNS, SERVICE_READ_COLUMNS } from './types';

/**
 * Nomor WA tiket tinggal di `service_contacts` (0106, hanya terbaca Admin dan
 * Pemilik) dan dibaca lewat sematan. Klien Supabase di sini palsu: yang diuji
 * adalah APA yang diminta adapter dan bagaimana ia memetakan jawabannya, bukan
 * PostgREST. Penegakan di database diuji di scripts/simulasi/uji-0106.sql dan
 * tests/integration/tier3m-teknisi-role.integration.test.ts.
 */
interface Call {
  table: string;
  select?: string;
  ilike?: [string, string];
  or?: string;
  rpc?: { name: string; args: Record<string, unknown> };
}
const calls: Call[] = [];
let rowsByTable: Record<string, unknown> = {};
let writeResult: unknown = null;

function builder(table: string) {
  const call: Call = { table };
  calls.push(call);
  const result = () => ({ data: rowsByTable[table] ?? [], error: null });
  const chain: Record<string, unknown> = {};
  const self = new Proxy(chain, {
    get(_t, prop: string) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res(result());
      return (...args: unknown[]) => {
        if (prop === 'select') call.select = String(args[0]);
        if (prop === 'ilike') call.ilike = [String(args[0]), String(args[1])];
        if (prop === 'or') call.or = String(args[0]);
        if (prop === 'upsert' || prop === 'update') return self;
        if (prop === 'single' || prop === 'maybeSingle') {
          return Promise.resolve({ data: prop === 'single' ? writeResult : (rowsByTable[table] ?? null), error: null });
        }
        return self;
      };
    },
  });
  return self;
}

vi.mock('./supabase-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./supabase-client')>()),
  getSupabase: () => ({
    from: (t: string) => builder(t),
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ table: `rpc:${name}`, rpc: { name, args } });
      return Promise.resolve({ data: rowsByTable[`rpc:${name}`] ?? [], error: null });
    },
  }),
  subscribeOrgTables: () => () => {},
}));

import { SupabaseAdapter } from './supabase-adapter';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const ID1 = '50000000-0000-4000-8000-000000000001';
let adapter: SupabaseAdapter;

beforeEach(() => {
  calls.length = 0;
  rowsByTable = {};
  writeResult = null;
  adapter = new SupabaseAdapter();
  adapter.setScope(ORG, null);
});

describe('kolom yang diminta', () => {
  it('daftar tiket menyematkan nomor; ekspor penuh memakai semua kolom + sematan', async () => {
    await adapter.list('services');
    expect(calls.at(-1)?.select).toBe(SERVICE_READ_COLUMNS);
    await adapter.list('services', { full: true });
    expect(calls.at(-1)?.select).toBe(SERVICE_ALL_COLUMNS);
    expect(SERVICE_READ_COLUMNS.endsWith(',service_contacts(phone)')).toBe(true);
    expect(SERVICE_READ_COLUMNS).not.toContain('history');
  });

  it('rentang tanggal dan get() tiket juga menyematkan nomor; tabel lain tak berubah', async () => {
    await adapter.listByDateRange('services', 'createdAt', '2026-11-01', '2026-11-30');
    expect(calls.at(-1)?.select).toBe(SERVICE_READ_COLUMNS);
    await adapter.get('services', ID1);
    expect(calls.at(-1)?.select).toBe(SERVICE_ALL_COLUMNS);
    await adapter.list('customers');
    expect(calls.at(-1)?.select).toBe('*');
  });
});

describe('pemetaan sematan nomor', () => {
  const row = (contact: unknown) => ({
    id: ID1,
    org_id: ORG,
    service_no: 'NS-0001',
    customer_name: 'Budi Santoso',
    customer_phone: '',
    service_contacts: contact,
  });

  it('Admin/Pemilik: nomor dari sematan menjadi customerPhone', async () => {
    rowsByTable.services = [row({ phone: '081234567890' })];
    const [s] = await adapter.list('services');
    expect(s.customerPhone).toBe('081234567890');
    expect(s).not.toHaveProperty('serviceContacts');
  });

  it('Teknisi: sematan kosong (RLS) menjadi nomor kosong, nama tetap terbaca', async () => {
    rowsByTable.services = [row(null)];
    const [s] = await adapter.list('services');
    expect(s.customerPhone).toBe('');
    expect(s.customerName).toBe('Budi Santoso');
  });

  it('sematan berbentuk larik juga dipahami', async () => {
    rowsByTable.services = [row([{ phone: '0812' }])];
    expect((await adapter.list('services'))[0].customerPhone).toBe('0812');
  });

  it('tabel tanpa sematan tak diberi customerPhone', async () => {
    rowsByTable.customers = [{ id: 'c1', org_id: ORG, name: 'Budi', phone: '0812' }];
    const [c] = await adapter.list('customers');
    expect(c).not.toHaveProperty('customerPhone');
    expect(c.phone).toBe('0812');
  });
});

describe('menulis tiket', () => {
  it('put() mengembalikan nomor yang dikirim, walau kolom hasil kosong (trigger memindahkannya)', async () => {
    writeResult = { id: ID1, org_id: ORG, customer_phone: '' };
    const saved = await adapter.put('services', { id: ID1, orgId: ORG, customerPhone: '081234567890' } as never);
    expect(saved.customerPhone).toBe('081234567890');
  });

  it('put() tanpa nomor (Teknisi) tidak mengarang nomor', async () => {
    writeResult = { id: ID1, org_id: ORG, customer_phone: '' };
    const saved = await adapter.put('services', { id: ID1, orgId: ORG, customerPhone: '' } as never);
    expect(saved.customerPhone).toBe('');
  });

  it('patch() mengembalikan nomor hanya bila ikut dikirim', async () => {
    writeResult = { id: ID1, org_id: ORG, customer_phone: '' };
    expect((await adapter.patch('services', ID1, { customerPhone: '0812' } as never)).customerPhone).toBe('0812');
    expect((await adapter.patch('services', ID1, { device: 'HP' } as never)).customerPhone).toBe('');
  });
});

describe('pencarian server', () => {
  it('kata kunci berbentuk nomor: id tiket dicari lewat RPC POST (bukan URL), lalu masuk ke filter', async () => {
    rowsByTable['rpc:service_ids_by_phone'] = [ID1, 'bukan-uuid'];
    await adapter.queryServices({ term: '0812-3456', limit: 50 });
    const rpc = calls.find((c) => c.table === 'rpc:service_ids_by_phone');
    expect(rpc?.rpc?.args).toEqual({ p_org_id: expect.any(String), p_query: '0812-3456' });
    // Dulu `ilike` per digit di query string GET: nomor masuk URL dan log API.
    expect(calls.some((c) => c.table === 'service_contacts')).toBe(false);
    const services = calls.filter((c) => c.table === 'services').at(-1);
    expect(services?.or).toContain(`id.in.(${ID1})`);
    expect(services?.or).not.toContain('customer_phone');
    expect(services?.or).not.toContain('bukan-uuid');
  });

  it('kata kunci biasa tidak mencari nomor', async () => {
    await adapter.queryServices({ term: 'samsung', limit: 50 });
    expect(calls.some((c) => c.table === 'rpc:service_ids_by_phone' || c.table === 'service_contacts')).toBe(false);
  });

  it('Teknisi (tabel tak terbaca): pencarian nomor tetap berjalan, tanpa id tambahan', async () => {
    rowsByTable['rpc:service_ids_by_phone'] = [];
    await adapter.queryServices({ term: '081234', limit: 50 });
    const services = calls.filter((c) => c.table === 'services').at(-1);
    expect(services?.or).not.toContain('id.in.');
  });
});
