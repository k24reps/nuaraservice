/**
 * TIER 2b — Gerbang auth Edge Function (kasus aman / negatif saja).
 *
 * Memanggil fungsi edge ter-deploy via fetch mentah dengan HANYA header `apikey`
 * (tanpa `Authorization` user dan tanpa `x-cron-secret`) → fungsi harus menolak.
 * Tidak mengubah state apa pun (berhenti di gerbang auth).
 *
 * Fungsi Nuara: health, auto-backup, backup-email. `delete-account` dibuang saat
 * salinan dari FixMaster (hapus akun permanen di luar scope), jadi tak boleh ada.
 *
 * Gateway langganan tidak termasuk: sejak 0047 pembayaran dikonfirmasi manual
 * oleh operator dan tidak memakai Edge Function publik.
 */
import { describe, it, expect } from 'vitest';
import { hasConfig, SUPABASE_URL, ANON_KEY } from './helpers';

const d = hasConfig ? describe : describe.skip;

async function callNoAuth(fn: string, body: unknown) {
  return fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

d('Tier 2b — Edge function menolak tanpa kredensial', () => {
  it('delete-account sudah tidak ada → 404', async () => {
    const res = await callNoAuth('delete-account', {});
    expect(res.status).toBe(404);
  });

  // Ditolak di gateway (401, JWT) atau di fungsi (403, x-cron-secret); keduanya sah, 200 tidak.
  it.each(['auto-backup', 'backup-email'])('%s tanpa Authorization dan x-cron-secret → ditolak', async (fn) => {
    const res = await callNoAuth(fn, {});
    expect([401, 403]).toContain(res.status);
  });
});
