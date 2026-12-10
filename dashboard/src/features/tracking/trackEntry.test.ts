import { describe, expect, it } from 'vitest';
import mainTsx from '@/main.tsx?raw';
import trackMainTsx from '@/trackMain.tsx?raw';
import routerTsx from '@/app/router.tsx?raw';
import appTsx from '@/App.tsx?raw';
import appMainTsx from '@/appMain.tsx?raw';
import registryTs from '@/i18n/registry.ts?raw';
import i18nIndexTs from '@/i18n/index.ts?raw';
import trackBaseTs from '@/i18n/trackBase.ts?raw';
import trackLocationTs from '@/lib/trackLocation.ts?raw';
import trackingTs from '@/lib/business/tracking.ts?raw';
import serviceTermsTs from '@/lib/business/serviceTerms.ts?raw';
import pageTsx from './TrackingPage.tsx?raw';
import trackClientTs from '@/data/track-client.ts?raw';
import trackCodeTs from '@/lib/business/trackCode.ts?raw';
import settingsTsx from '@/features/settings/BusinessSettings.tsx?raw';
import viteConfig from '../../../vite.config.ts?raw';
import pkg from '../../../package.json?raw';

/**
 * L-89 (F-04.6): halaman lacak dibuka pelanggan di jaringan seluler, jadi tak boleh ikut mengunduh
 * dashboard (sesi login, Supabase, router aplikasi). Tes bentuk-sumber ini menjaga pemisahannya:
 * sekali satu impor statis kembali, ±50 kB atau lebih diam-diam ikut terunduh lagi.
 */
describe('Halaman lacak tidak menarik dashboard (L-89)', () => {
  it('klien lacak memakai fetch, bukan supabase-js, dan hanya mengimpor modul ringan', () => {
    expect(trackClientTs).not.toContain('@supabase/supabase-js');
    expect(trackClientTs).not.toContain("from './supabase-client'");
    const imports = [...trackClientTs.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['@/lib/business/serverMessage', '@/lib/business/trackCode']);
    expect(trackCodeTs).not.toMatch(/^import /m);
  });

  it('TrackingPage tidak mengimpor sesi, demo, repository, atau supabase-client', () => {
    expect(pageTsx).not.toMatch(/from '@\/stores\/(session|demo|auth)'/);
    expect(pageTsx).not.toMatch(/from '@\/data'/);
    expect(pageTsx).not.toMatch(/from '@\/data\/(supabase-client|supabase-adapter|local-adapter)'/);
    expect(pageTsx).toContain("from '@/data/track-client'");
    // Pratinjau lokal dimuat lewat import() supaya repository tak ikut terunduh.
    expect(pageTsx).toContain("await import('./trackLocal')");
  });

  it('titik masuk lacak tidak mengimpor aplikasi, router aplikasi, atau Supabase', () => {
    expect(trackMainTsx).not.toMatch(/from '\.\/(App|appMain)'/);
    expect(trackMainTsx).not.toMatch(/from '\.\/app\/(router|AuthGate)'/);
    expect(trackMainTsx).not.toContain('supabase');
    expect(routerTsx).not.toContain('trackHostRoutes');
  });

  it('main.tsx memulai pertanyaan ke server sebelum memuat titik masuk, tanpa impor statis keduanya', () => {
    expect(mainTsx).toContain('prefetchTrack(window.location.pathname, onTrackHost)');
    expect(mainTsx).toContain("import('./trackMain').then((m) => m.mount())");
    expect(mainTsx).toContain("await import('./appMain')");
    expect(mainTsx).not.toMatch(/^import .*(trackMain|appMain|App)'/m);
    expect(mainTsx.indexOf('prefetchTrack(')).toBeLessThan(mainTsx.indexOf("import('./trackMain')"));
  });

  it('pembantu preload dipisah supaya titik masuk tak menunggu react + router', () => {
    expect(viteConfig).toContain("return 'preload-helper'");
  });

  it('Vercel Analytics sudah dibuang (galat konsol, tak ada yang membaca angkanya)', () => {
    expect(appTsx).not.toContain('Analytics');
    expect(pkg).not.toContain('@vercel/analytics');
  });

  it('tautan website di kaki halaman: tab baru, tanpa membocorkan kode lacak lewat referrer', () => {
    expect(pageTsx).toContain("const WEBSITE_URL = 'https://nuaraservice.my.id';");
    const link = /<a\s+href=\{WEBSITE_URL\}[\s\S]*?>/.exec(pageTsx)?.[0] ?? '';
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener"');
    expect(link).toContain('referrerPolicy="origin"');
  });

  it('logo diperkecil ke 192 px saat diunggah (lebar logo nota termal), bukan 256', () => {
    expect(settingsTsx).toContain('const MAX = 192;');
    expect(pageTsx).toMatch(/<img\s+src=\{orgLogoUrl\}[\s\S]*?width=\{56\}[\s\S]*?height=\{56\}/);
  });
});

/**
 * L-91 (F-04.6): dua beban terbesar di unduhan pelanggan, react-router (±30 kB gzip) dan kamus penuh
 * (±34 kB), dipotong dari host lacak. Tes bentuk-sumber ini menjaga agar satu impor statis tak
 * mengembalikannya diam-diam.
 */
describe('Host lacak tanpa router dan kamus penuh (L-91)', () => {
  const trackGraph = {
    'TrackingPage.tsx': pageTsx,
    'trackMain.tsx': trackMainTsx,
    'trackLocation.ts': trackLocationTs,
    'business/tracking.ts': trackingTs,
    'business/serviceTerms.ts': serviceTermsTs,
    'track-client.ts': trackClientTs,
  };

  it('tak satu pun berkas host lacak mengimpor react-router', () => {
    for (const [name, src] of Object.entries(trackGraph)) {
      expect(src, name).not.toMatch(/from 'react-router/);
    }
  });

  it('tak satu pun berkas host lacak mengimpor kamus penuh (nilai); tipe saja boleh', () => {
    for (const [name, src] of Object.entries(trackGraph)) {
      expect(src, name).not.toMatch(/^import (?!type )[^;]*from '(@\/i18n\/(id|full)|\.\/(id|full))';/m);
    }
    // Registri tak mengimpor id.ts sebagai nilai: titik masuk mendaftarkan kamusnya sendiri.
    expect(registryTs).not.toMatch(/^import (?!type )[^;]*from '\.\/id';/m);
    expect(i18nIndexTs).not.toMatch(/^import (?!type )[^;]*from '\.\/id';/m);
    expect(trackBaseTs).toContain("from './idTrack'");
    expect(trackBaseTs).not.toContain("'./id'");
  });

  it('host lacak mendaftarkan kamus kecil, dashboard kamus penuh; keduanya sebagai impor pertama', () => {
    const first = (src: string) => /^import '([^']+)';/m.exec(src)?.[1];
    expect(first(trackMainTsx)).toBe('./i18n/trackBase');
    expect(first(appMainTsx)).toBe('./i18n/full');
    expect(trackMainTsx.indexOf("import './i18n/trackBase'")).toBeLessThan(trackMainTsx.indexOf('import { StrictMode'));
    expect(appMainTsx.indexOf("import './i18n/full'")).toBeLessThan(appMainTsx.indexOf('import { StrictMode'));
  });

  it('halaman lacak memakai penerjemah bertipe kamus lacak, bukan useT penuh', () => {
    expect(pageTsx).toContain('useTrackT()');
    expect(pageTsx).not.toMatch(/\buseT\(\)/);
    // Pembantu yang menerima `t` dari halaman lacak juga bertipe sempit: kunci di luar kamus lacak = galat build.
    expect(trackingTs).toContain('t: (key: TrackKey) => string');
    expect(serviceTermsTs).toContain('tr: (key: TrackKey) => string');
  });
});
