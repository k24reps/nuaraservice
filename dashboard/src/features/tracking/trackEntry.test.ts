import { describe, expect, it } from 'vitest';
import mainTsx from '@/main.tsx?raw';
import trackMainTsx from '@/trackMain.tsx?raw';
import trackRoutesTsx from '@/app/trackRoutes.tsx?raw';
import routerTsx from '@/app/router.tsx?raw';
import appTsx from '@/App.tsx?raw';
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
    expect(trackRoutesTsx).not.toMatch(/AuthGate|AppLayout/);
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
