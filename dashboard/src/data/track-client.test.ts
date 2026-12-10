import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();

const load = async () => {
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:8000');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  return import('./track-client');
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const baseRow = {
  service_no: 'NS-0042',
  device: 'ASUS A409',
  category: 'Laptop',
  status: 'selesai',
  org_name: 'Nuara Service',
  org_phone: '082118218747',
  org_address: 'Jl. Ibu Ganirah',
  org_logo_url: null,
  org_public_note: null,
  warranty_service_until: null,
  warranty_parts_until: null,
  part_warranties: null,
  picked_up: false,
  public_history: [],
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('RPC kode lacak (0100)', () => {
  it('memanggil RPC anon lewat POST dengan kunci anon dan kode di badan', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(json([]));
    await m.trackServiceByCode('7K3M9QXR2D');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/rest/v1/rpc/track_service_by_code');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ apikey: 'anon', Authorization: 'Bearer anon' });
    expect(JSON.parse(init.body as string)).toEqual({ p_code: '7K3M9QXR2D' });
  });

  // Halaman lacak harus bisa membedakan "tunggu semenit" dari "kode salah";
  // keduanya dulu jatuh ke pesan yang sama.
  it('HTTP 429 dari batas per IP menjadi TrackRateLimitedError', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(json({ code: 'PT429', message: 'rate_limited' }, 429));
    await expect(m.trackServiceByCode('7K3M9QXR2D')).rejects.toBeInstanceOf(m.TrackRateLimitedError);
  });

  it('galat lain tetap Error biasa; nol baris = null', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(json({ code: '500', message: 'boom' }, 500));
    const err = await m.trackServiceByCode('7K3M9QXR2D').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(m.TrackRateLimitedError);
    fetchMock.mockReturnValueOnce(json([]));
    expect(await m.trackServiceByCode('7K3M9QXR2D')).toBeNull();
  });

  it('badan galat yang bukan JSON tetap menjadi Error biasa', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(Promise.resolve(new Response('<html>bad gateway</html>', { status: 502 })));
    const err = await m.trackServiceByCode('7K3M9QXR2D').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(m.TrackRateLimitedError);
  });

  it('baris kode dipetakan ke bentuk yang sama dengan track_service', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(
      json([
        {
          ...baseRow,
          service_no: 'FM-0007',
          device: 'iPhone 12',
          category: 'HP',
          status: 'pengerjaan',
          org_name: 'TechFix',
          org_phone: null,
          org_address: null,
          picked_up: null,
          public_history: null,
        },
      ]),
    );
    expect(await m.trackServiceByCode('7K3M9QXR2D')).toMatchObject({
      serviceNo: 'FM-0007',
      orgPhone: '',
      orgNote: '',
      partWarranties: [],
      pickedUp: false,
      publicHistory: [],
    });
  });

  it('kolom 0114 dipetakan; server lama tanpa kolom `active` dibaca aktif', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(json([baseRow]));
    expect((await m.trackServiceByCode('7K3M9QXR2D'))?.active).toBe(true);
    fetchMock.mockReturnValueOnce(
      json([
        {
          ...baseRow,
          active: true,
          accessories: 'Charger, tas',
          org_privacy_notice: 'Data untuk servis.',
          org_lat: -6.9,
          org_lng: 107.5,
        },
      ]),
    );
    expect(await m.trackServiceByCode('7K3M9QXR2D')).toMatchObject({
      active: true,
      accessories: 'Charger, tas',
      orgPrivacyNotice: 'Data untuk servis.',
      orgLat: -6.9,
      orgLng: 107.5,
    });
  });

  it('baris tidak aktif (0114): hanya kontak toko, isian tiket kosong', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(
      json([
        {
          ...baseRow,
          service_no: null,
          device: null,
          category: null,
          status: null,
          org_address: null,
          picked_up: null,
          active: false,
          accessories: null,
          org_privacy_notice: null,
          org_lat: null,
          org_lng: null,
        },
      ]),
    );
    expect(await m.trackServiceByCode('ZZZZZZZZZZ')).toMatchObject({
      active: false,
      serviceNo: '',
      device: '',
      orgName: 'Nuara Service',
      orgPhone: '082118218747',
      publicHistory: [],
      orgLat: null,
    });
  });
});

// L-89: pertanyaan ke server dimulai di titik masuk, sebelum halaman lacak selesai diunduh.
describe('trackLookupCode: kode yang akan ditanyakan halaman untuk sebuah alamat', () => {
  it('/t/<kode> di host mana pun, dirapikan seperti halamannya', async () => {
    const m = await load();
    expect(m.trackLookupCode('/t/7k3m-9qxr2d', false)).toBe('7K3M9QXR2D');
    expect(m.trackLookupCode('/t/7K3M9QXR2D', true)).toBe('7K3M9QXR2D');
  });

  it('/<kode> hanya di host lacak; di host aplikasi bukan urusan halaman lacak', async () => {
    const m = await load();
    expect(m.trackLookupCode('/7K3M9QXR2D', true)).toBe('7K3M9QXR2D');
    expect(m.trackLookupCode('/7K3M9QXR2D', false)).toBeNull();
    expect(m.trackLookupCode('/services', false)).toBeNull();
  });

  it('kode salah bentuk dikirim apa adanya; alamat tanpa kode di host lacak = kode kosong', async () => {
    const m = await load();
    expect(m.trackLookupCode('/masuk', true)).toBe('masuk');
    expect(m.trackLookupCode('/', true)).toBe('');
    expect(m.trackLookupCode('/a/b/c', true)).toBe('');
  });
});

describe('prefetchTrack: jawaban yang sudah diminta dipakai satu kali', () => {
  it('pemanggil pertama dengan kode yang sama memakai jawaban awal, tanpa permintaan kedua', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(json([baseRow]));
    m.prefetchTrack('/7K3M9QXR2D', true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await m.trackServiceByCode('7K3M9QXR2D')).toMatchObject({ serviceNo: 'NS-0042' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Coba lagi (atau kunjungan berikutnya) bertanya ke server lagi, tidak memakai jawaban basi.
    fetchMock.mockReturnValueOnce(json([baseRow]));
    await m.trackServiceByCode('7K3M9QXR2D');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('kode lain tidak memakai jawaban awal', async () => {
    const m = await load();
    fetchMock.mockImplementation(() => json([baseRow]));
    m.prefetchTrack('/7K3M9QXR2D', true);
    await m.trackServiceByCode('ZZZZZZZZZZ');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('galat awal sampai ke pemakainya, bukan ditelan', async () => {
    const m = await load();
    fetchMock.mockReturnValueOnce(json({ code: 'PT429', message: 'rate_limited' }, 429));
    m.prefetchTrack('/7K3M9QXR2D', true);
    await expect(m.trackServiceByCode('7K3M9QXR2D')).rejects.toBeInstanceOf(m.TrackRateLimitedError);
  });

  it('alamat di luar halaman lacak tidak memicu permintaan', async () => {
    const m = await load();
    m.prefetchTrack('/services', false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
