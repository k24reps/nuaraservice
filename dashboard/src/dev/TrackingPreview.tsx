import { useEffect, useMemo, useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { TrackingPage } from '@/features/tracking/TrackingPage';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import { useDemoStore } from '@/stores/demo';
import { useSessionStore } from '@/stores/session';
import { seedDemoWorkspace } from './seed';

/**
 * Pratinjau halaman lacak di `/dev/lacak`, KHUSUS dev server (App.tsx memasangnya
 * di balik `import.meta.env.DEV`). Rute `/track` publik tak ada di MemoryRouter
 * `/demo`, dan tanpa Supabase halamannya tak punya data, jadi ini memasang data
 * contoh lalu merender TrackingPage di MemoryRouter sendiri.
 *
 * Parameter: `no` = nomor tiket contoh (FM-0001 ... FM-0008), `kode` = mode kode
 * (mode lokal tak punya kode, jadi hasilnya link tidak aktif tanpa tombol chat),
 * `gagal=1` = baca data selalu gagal, `terburuk=1` = toko dan tiket bernama sangat panjang.
 *
 * L-77: `rute=titik|alamat|tidak` (titik workshop terisi / hanya alamat / keduanya kosong,
 * bawaan `titik`), `privasi=0` (tanpa pemberitahuan privasi, bawaan ada), `mati=1` (tiket
 * diambil 60 hari lalu tanpa garansi: link tidak aktif), `kembali=1` (tiket batal yang
 * unitnya sudah dikembalikan), `rahasia=1` (semua catatan riwayat berisi penanda RAHASIA,
 * dipakai skrip untuk membuktikan catatan dan nama staf tak pernah tampil).
 * Teks privasi di sini hanya contoh pratinjau; teks sungguhan ditulis Pemilik di Pengaturan.
 */
class FailingAdapter extends InMemoryAdapter {
  async getSingleton(): Promise<never> {
    throw new Error('gagal dimuat (pratinjau)');
  }
}

const LONG_WORD = 'Wk'.repeat(40);

export function TrackingPreview() {
  const q = new URLSearchParams(window.location.search);
  const no = q.get('no') ?? 'FM-0001';
  const kode = q.get('kode');
  const gagal = q.get('gagal') === '1';
  const terburuk = q.get('terburuk') === '1';
  const rute = q.get('rute') ?? 'titik';
  const privasi = q.get('privasi') !== '0';
  const mati = q.get('mati') === '1';
  const kembali = q.get('kembali') === '1';
  const rahasia = q.get('rahasia') === '1';
  const [ready, setReady] = useState(false);

  // TrackingPage tak lagi membaca sesi login (L-89), jadi toko contoh dikirim lewat `?org=`, seperti link
  // bersama. Dibaca saat `ready`: sesi baru terisi setelah seed selesai.
  const router = useMemo(() => {
    const org = ready ? (useSessionStore.getState().org?.id ?? '') : '';
    return createMemoryRouter(
      [
        { path: '/track', element: <TrackingPage /> },
        { path: '/t/:code', element: <TrackingPage /> },
      ],
      { initialEntries: [kode ? `/t/${kode}` : `/track?no=${no}&org=${org}`] },
    );
  }, [kode, no, ready]);

  useEffect(() => {
    let cancelled = false;
    installRepository(new InMemoryAdapter());
    useDemoStore.getState().enter();
    void (async () => {
      await seedDemoWorkspace('Nuara Service');
      // Efek jalan dua kali di StrictMode: putaran yang dibatalkan tak boleh memasang
      // FailingAdapter di tengah penyiapan putaran kedua.
      if (cancelled) return;
      {
        const org = await repository.getSingleton('organization');
        if (org) {
          await repository.setSingleton('organization', {
            ...org,
            phone: org.phone || '0821-1821-8747',
            address: rute === 'tidak' ? '' : 'Jl. Ibu Ganirah No. 115, Cimahi Selatan',
            settings: {
              ...(org.settings ?? {}),
              privacyNotice: privasi
                ? 'Contoh pemberitahuan privasi: data pelanggan hanya dipakai untuk keperluan servis ini.'
                : '',
            },
          });
        }
        const primary = (await repository.list('outlets')).find((o) => o.isPrimary);
        if (primary && rute === 'titik') {
          await repository.patch('outlets', primary.id, { lat: -6.9175, lng: 107.5321 });
        }
      }
      for (const s of await repository.list('services')) {
        if (s.serviceNo.toLowerCase() !== no.toLowerCase()) continue;
        const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
        if (mati) {
          await repository.patch('services', s.id, {
            pickedUp: true,
            pickedUpAt: day(60),
            warrantyServiceUntil: null,
            warrantyPartsUntil: null,
            spareparts: [],
          });
        }
        if (kembali) {
          await repository.patch('services', s.id, {
            status: 'batal',
            pickedUp: true,
            pickedUpAt: day(2),
            history: [
              ...(s.history ?? []),
              { at: day(5), status: 'batal', by: '', byName: 'Staf', note: 'Pelanggan tidak jadi', internal: false, refund: 0 },
              { at: day(2), status: 'edit', by: '', byName: 'Staf', note: 'Barang diambil pelanggan', internal: false },
            ],
          });
        }
        if (rahasia) {
          // Baca ulang: `kembali` baru saja menambah entri ke salinan yang tersimpan.
          const cur = (await repository.list('services')).find((x) => x.id === s.id) ?? s;
          await repository.patch('services', s.id, {
            history: (cur.history ?? []).map((h) => ({
              ...h,
              byName: 'RAHASIA-STAF',
              ...(h.note === 'Barang diambil pelanggan' || h.note === 'Tanda ambil dibatalkan' ? {} : { note: 'RAHASIA-CATATAN' }),
            })),
          });
        }
      }
      if (terburuk) {
        const org = await repository.getSingleton('organization');
        if (org) {
          await repository.setSingleton('organization', {
            ...org,
            name: `Nuara Service ${LONG_WORD}`,
            phone: '0821-1821-8747',
            address: `Jl. Ibu Ganirah No. 115, Cibeber, Cimahi Selatan ${LONG_WORD}`,
            settings: {
              ...(org.settings ?? {}),
              publicNote: `Senin sampai Kamis 09.00-21.00.\nJumat 13.00-21.00.\nBawa nota ini saat mengambil unit. ${LONG_WORD}`,
            },
          });
        }
        for (const s of await repository.list('services')) {
          await repository.patch('services', s.id, {
            device: `Laptop ${LONG_WORD}`,
            category: `Kategori ${LONG_WORD}`,
            history: (s.history ?? []).map((h) => ({ ...h, note: `${h.note} ${LONG_WORD}` })),
          });
        }
      }
      if (cancelled) return;
      if (gagal) installRepository(new FailingAdapter());
      setReady(true);
    })();
    return () => {
      cancelled = true;
      useDemoStore.getState().exit();
      useSessionStore.getState().reset();
      resetRepository();
    };
  }, [gagal, terburuk, no, rute, privasi, mati, kembali, rahasia]);

  if (!ready) return null;
  return <RouterProvider router={router} />;
}
