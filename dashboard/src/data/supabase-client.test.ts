import { afterEach, describe, expect, it, vi } from 'vitest';

// Kanal palsu yang meniru realtime-js: removeChannel() memanggil callback
// subscribe milik kanal itu dengan 'CLOSED' (RealtimeChannel.unsubscribe
// "Triggers onClose() hooks").
const channels: { cb?: (s: string) => void }[] = [];
const fakeClient = {
  channel: () => {
    const ch: {
      cb?: (s: string) => void;
      state: string;
      on: () => unknown;
      subscribe: (cb: (s: string) => void) => void;
    } = {
      state: 'joining',
      on: () => ch,
      subscribe: (cb) => {
        // Kanal sungguhan berstatus 'joined' setelah SUBSCRIBED; health timer
        // membacanya.
        ch.cb = (s) => {
          ch.state = s === 'SUBSCRIBED' ? 'joined' : 'closed';
          cb(s);
        };
      },
    };
    channels.push(ch);
    return ch;
  },
  removeChannel: (ch: { cb?: (s: string) => void }) => {
    ch.cb?.('CLOSED');
    return Promise.resolve('ok');
  },
  rpc: vi.fn(),
};
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('subscribeOrgTables', () => {
  it('kanal lama yang dibuang tidak memicu reconnect (putaran notifyAll)', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:8000');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    const { subscribeOrgTables } = await import('./supabase-client');

    const statuses: string[] = [];
    const stop = subscribeOrgTables('org', ['services'], () => {}, (s) => statuses.push(s));
    channels[0].cb!('SUBSCRIBED');
    // Satu putus sungguhan (mis. token kedaluwarsa) → satu reconnect.
    channels[0].cb!('CHANNEL_ERROR');
    await vi.advanceTimersByTimeAsync(2_000);
    channels[1].cb!('SUBSCRIBED');
    // Beri waktu lama: tidak boleh ada kanal ketiga, dan 'live' hanya dua kali.
    await vi.advanceTimersByTimeAsync(120_000);

    expect(channels).toHaveLength(2);
    expect(statuses.filter((s) => s === 'live')).toHaveLength(2);
    stop();
  });
});

describe('RPC jejak cetak (0100)', () => {
  const load = async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:8000');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    return import('./supabase-client');
  };

  // Sebelum 0100 diterapkan RPC-nya belum ada. Mencetak tetap jalan: alamat
  // lama dan tanpa penanda salinan.
  it('jejak cetak: galat apa pun (mis. RPC belum ada) → null', async () => {
    const m = await load();
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    expect(await m.fetchServicePrintMeta({ orgId: 'o', serviceId: 's' })).toBeNull();
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Forbidden' } });
    expect(await m.markServicePrintedRpc({ orgId: 'o', serviceId: 's', kind: 'intake' })).toBeNull();
  });

  it('jejak cetak dipetakan dari baris pertama', async () => {
    const m = await load();
    fakeClient.rpc.mockResolvedValueOnce({
      data: [
        {
          track_code: '7K3M9QXR2D',
          print_count: 2,
          last_printed_at: '2026-11-12T02:05:00Z',
          last_printed_kind: 'service',
        },
      ],
      error: null,
    });
    expect(await m.markServicePrintedRpc({ orgId: 'o', serviceId: 's', kind: 'service' })).toEqual({
      trackCode: '7K3M9QXR2D',
      printCount: 2,
      lastPrintedAt: '2026-11-12T02:05:00Z',
      lastPrintedKind: 'service',
    });
    expect(fakeClient.rpc).toHaveBeenLastCalledWith('mark_service_printed', {
      p_org_id: 'o',
      p_service_id: 's',
      p_kind: 'service',
    });
  });
});
