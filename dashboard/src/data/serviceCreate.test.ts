import { describe, expect, it } from 'vitest';
import { isConnectionError, isDuplicateClientKey, saveNewService, type ServiceWriter } from './serviceCreate';
import type { Service } from './types';

const rec = (over: Partial<Service> = {}) => ({ id: 's-new', serviceNo: 'NS-0012', clientKey: 'form-0001-abcdef', ...over }) as Service;
const dupError = () => Object.assign(new Error('duplicate key value violates unique constraint "uq_services_client_key"'), { code: '23505' });

describe('isDuplicateClientKey', () => {
  it('hanya unique violation pada indeks penanda form', () => {
    expect(isDuplicateClientKey(dupError())).toBe(true);
    expect(isDuplicateClientKey(Object.assign(new Error('duplicate key ... "services_pkey"'), { code: '23505' }))).toBe(false);
    expect(isDuplicateClientKey(Object.assign(new Error('uq_services_client_key'), { code: '42501' }))).toBe(false);
    expect(isDuplicateClientKey(null)).toBe(false);
    expect(isDuplicateClientKey('x')).toBe(false);
  });
});

describe('isConnectionError', () => {
  it('perangkat offline selalu dianggap koneksi putus', () => {
    expect(isConnectionError(new Error('apa pun'), false)).toBe(true);
  });
  it('pesan jaringan dari peramban', () => {
    for (const m of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'Network request failed', 'TypeError: fetch failed']) {
      expect(isConnectionError(new TypeError(m), true), m).toBe(true);
    }
  });
  it('penolakan dari server bukan koneksi putus', () => {
    expect(isConnectionError(new Error('Ditolak: tindakan ini memerlukan peran owner/admin'), true)).toBe(false);
    expect(isConnectionError(dupError(), true)).toBe(false);
  });
});

describe('saveNewService: Coba lagi tidak menggandakan tiket (F-01.11, L-75)', () => {
  it('simpan pertama berhasil: tiket baru, bukan ulangan', async () => {
    const saved = rec({ serviceNo: 'NS-0012' });
    const writer: ServiceWriter = { put: async () => saved };
    expect(await saveNewService(writer, rec())).toEqual({ service: saved, replayed: false });
  });

  it('simpan kedua dengan penanda yang sama: memakai tiket yang sudah ada', async () => {
    const existing = rec({ id: 's-first', serviceNo: 'NS-0012' });
    let asked = '';
    const writer: ServiceWriter = {
      put: async () => {
        throw dupError();
      },
      getServiceByClientKey: async (key) => {
        asked = key;
        return existing;
      },
    };
    const result = await saveNewService(writer, rec({ id: 's-second' }));
    expect(result).toEqual({ service: existing, replayed: true });
    expect(asked).toBe('form-0001-abcdef');
  });

  it('dua kali Simpan dengan penanda sama = satu tiket di penyimpanan', async () => {
    const store = new Map<string, Service>();
    const writer: ServiceWriter = {
      put: async (_c, r) => {
        if ([...store.values()].some((x) => x.clientKey === r.clientKey)) throw dupError();
        store.set(r.id, r);
        return r;
      },
      getServiceByClientKey: async (key) => [...store.values()].find((x) => x.clientKey === key) ?? null,
    };
    const a = await saveNewService(writer, rec({ id: 'a' }));
    const b = await saveNewService(writer, rec({ id: 'b' }));
    expect(store.size).toBe(1);
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.service.id).toBe('a');
  });

  it('penanda kembar tetapi tiketnya tak ditemukan, atau galat lain: dilempar apa adanya', async () => {
    const dupNotFound: ServiceWriter = {
      put: async () => {
        throw dupError();
      },
      getServiceByClientKey: async () => null,
    };
    await expect(saveNewService(dupNotFound, rec())).rejects.toThrow('uq_services_client_key');
    const other: ServiceWriter = {
      put: async () => {
        throw new TypeError('Failed to fetch');
      },
    };
    await expect(saveNewService(other, rec())).rejects.toThrow('Failed to fetch');
    const noKey: ServiceWriter = {
      put: async () => {
        throw dupError();
      },
      getServiceByClientKey: async () => rec(),
    };
    await expect(saveNewService(noKey, rec({ clientKey: undefined }))).rejects.toThrow('uq_services_client_key');
  });
});
