import { useMemo, useSyncExternalStore } from 'react';

/**
 * Alamat halaman lacak dibaca langsung dari browser (L-91, F-04.6), bukan lewat react-router: router
 * ±30 kB gzip hanya dipakai halaman ini untuk membaca kode dan berpindah ke kode lain, dan pelanggan
 * yang membuka link lacak tak perlu mengunduhnya.
 */

/** Peristiwa yang dikirim `goToTrackPath`; `pushState` tidak memicu `popstate` sendiri. */
const CHANGE_EVENT = 'nuara:track-location';

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Kode lacak dari jalur alamat, dengan bentuk yang sama seperti rute lama: `/t/<kode>` (link lama dan
 * host aplikasi) dan `/<kode>` (alamat QR nota di host lacak). Garis miring penutup diabaikan. Jalur lain
 * (`/`, `/masuk`, `/a/b`) tidak punya kode: server menjawabnya sebagai link tidak aktif (AFD 396).
 */
export function trackCodeFromPath(pathname: string): string | undefined {
  const parts = pathname.split('/').filter((p) => p !== '');
  if (parts.length === 2 && parts[0] === 't') return safeDecode(parts[1]);
  if (parts.length === 1) return safeDecode(parts[0]);
  return undefined;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Kode dan parameter alamat lacak; bentuk yang dikembalikan `useTrackLocation`. */
export interface TrackAt {
  code: string | undefined;
  params: URLSearchParams;
}

const snapshot = () => window.location.pathname + window.location.search;

/** Kode dari jalur dan parameter `?org=` / `?no=` (pratinjau lokal); diperbarui saat alamat berganti. */
export function useTrackLocation(): TrackAt {
  const current = useSyncExternalStore(subscribe, snapshot, () => '/');
  return useMemo(() => {
    const q = current.indexOf('?');
    const path = q === -1 ? current : current.slice(0, q);
    return {
      code: trackCodeFromPath(path),
      params: new URLSearchParams(q === -1 ? '' : current.slice(q)),
    };
  }, [current]);
}

/** Pindah ke jalur lacak lain tanpa memuat ulang halaman; tombol Kembali tetap membawa ke kode sebelumnya. */
export function goToTrackPath(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
