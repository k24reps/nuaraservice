import { describe, expect, it } from 'vitest';
import { recordWaSend } from './waSend';
import type { Service, ServiceHistoryEntry } from './types';

const NOW = '2026-12-01T10:00:00.000Z';
const sari = { id: 'm-sari', name: 'Admin Sari' };
const old: ServiceHistoryEntry = { at: '2026-12-01T08:00:00.000Z', status: 'diterima', by: '', byName: 'Uji', note: 'Unit diterima', internal: false };

function fakeRepo(row: Partial<Service>, failPatch = false) {
  const patches: Partial<Service>[] = [];
  return {
    patches,
    repo: {
      get: async () => ({ id: 's1', history: [old], ...row }) as Service,
      patch: async (_c: 'services', _id: string, fields: Partial<Service>) => {
        if (failPatch) throw new TypeError('Failed to fetch');
        patches.push(fields);
        return {} as Service;
      },
    },
  };
}

describe('recordWaSend (L-76)', () => {
  const svc = { id: 's1', history: [] } as unknown as Service;

  it('pesan Selesai: satu entri internal ditambahkan ke riwayat TERBARU; tanpa mengubah penanda link', async () => {
    const { repo, patches } = fakeRepo({});
    await recordWaSend(repo as never, svc, 'selesai', sari, NOW);
    expect(patches).toHaveLength(1);
    expect(patches[0].history).toEqual([old, expect.objectContaining({ note: 'Pesan Selesai dikirim', byName: 'Admin Sari', at: NOW, internal: true })]);
    expect(patches[0]).not.toHaveProperty('linkSentAt');
  });

  it('pesan Diterima pertama kali: penanda link ikut diisi', async () => {
    const { repo, patches } = fakeRepo({});
    await recordWaSend(repo as never, svc, 'diterima', sari, NOW);
    expect(patches[0].linkSentAt).toBe(NOW);
  });

  it('pesan Diterima yang kedua tidak menimpa waktu pertama', async () => {
    const { repo, patches } = fakeRepo({ linkSentAt: '2026-12-01T09:00:00.000Z' });
    await recordWaSend(repo as never, svc, 'diterima', sari, NOW);
    expect(patches[0]).not.toHaveProperty('linkSentAt');
    expect(patches[0].history).toHaveLength(2);
  });

  it('jenis lain (konfirmasi, ulasan, ...) tak pernah mengisi penanda link', async () => {
    for (const kind of ['konfirmasi', 'tunggu', 'selesai', 'pengingat_ambil', 'diambil', 'ulasan', 'batal'] as const) {
      const { repo, patches } = fakeRepo({});
      await recordWaSend(repo as never, svc, kind, sari, NOW);
      expect(patches[0], kind).not.toHaveProperty('linkSentAt');
    }
  });

  it('tidak mengubah updatedAt (mengirim kabar bukan aktivitas pengerjaan)', async () => {
    const { repo, patches } = fakeRepo({});
    await recordWaSend(repo as never, svc, 'selesai', sari, NOW);
    expect(patches[0]).not.toHaveProperty('updatedAt');
  });

  it('pencatatan gagal (koneksi putus): galat dilempar, supaya WhatsApp tidak dibuka', async () => {
    const { repo } = fakeRepo({}, true);
    await expect(recordWaSend(repo as never, svc, 'diterima', sari, NOW)).rejects.toThrow('Failed to fetch');
  });
});
