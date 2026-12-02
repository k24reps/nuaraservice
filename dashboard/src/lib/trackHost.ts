/**
 * Alamat publik halaman lacak (PRD F-04.1, AFD S-07, P31.2): `https://lacak.nuaraservice.my.id/<kode>`.
 * Host lacak diatur lewat `VITE_TRACK_ORIGIN`. Selama belum diisi (sebelum DNS di L-44), link memakai host
 * aplikasi dengan bentuk lama `/t/<kode>`, yang juga tetap terbuka sesudahnya.
 */

/** Asal (skema + host) halaman lacak dari env, atau null bila tidak diisi atau bukan https. */
export function parseTrackOrigin(raw: string | undefined | null): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function trackOrigin(): string | null {
  return parseTrackOrigin(import.meta.env.VITE_TRACK_ORIGIN as string | undefined);
}

/** Halaman ini dibuka di host lacak: router hanya memuat halaman lacak. */
export function isTrackHost(host: string = window.location.host, origin: string | null = trackOrigin()): boolean {
  return !!origin && new URL(origin).host === host;
}

/** Jalur sebuah kode di host yang sedang dibuka: `/<kode>` di host lacak, `/t/<kode>` di host aplikasi. */
export function trackPath(code: string, onTrackHost: boolean = isTrackHost()): string {
  return onTrackHost ? `/${code}` : `/t/${code}`;
}
