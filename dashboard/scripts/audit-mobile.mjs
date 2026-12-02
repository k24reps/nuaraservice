/**
 * Audit mobile — mencari SEMUA sumber scroll horizontal, baik yang tak sengaja
 * (dokumen meluber) maupun yang dulu disengaja (carousel scroll-snap).
 *
 * Lewat /demo + navigasi via klik link (BUKAN page.goto ke rute app — itu
 * me-reload SPA dan membuang state demo; root sekarang landing cloud, bukan
 * lagi wizard "Isi data demo"). Lihat "Decisions & Bug Fixes.md" § pelajaran
 * tooling screenshot. Tiga rezim navigasi mengikuti breakpoint nyata sidebar:
 *   >1024px   sidebar tetap, link langsung diklik
 *   721-1024  sidebar drawer off-canvas, dibuka lewat hamburger dulu
 *   <=720     bottom nav; 4 tujuan langsung + sisanya di sheet "Lainnya"
 * Run: node scripts/audit-mobile.mjs
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:5183';
// Lebar ponsel nyata. 320 = batas bawah yang masih dipakai (SE lama, Android murah).
// WIDTHS=744,834,1025,1112,1152 untuk menyapu pita tablet.
const WIDTHS = (process.env.WIDTHS || '320,360,375,390,414').split(',').map(Number);
// Tablet bukan ponsel: sidebar muncul di >=1025px sehingga ruang konten
// justru MENYUSUT saat viewport melebar. isMobile dimatikan di >=768px.
const MOBILE = Number(process.env.MOBILE ?? 1) === 1;
const PAGES = ['/', '/services', '/calculator', '/pos', '/customers', '/suppliers',
  '/finance', '/tasks', '/attendance', '/reports', '/activity', '/settings',
  // Tab Nota & Struk (dok pratinjau menempel, panelnya melayang) dan Tarif (baris
  // template bertumpuk): tak terlihat dari /settings, yang membuka tab pertama.
  '/settings?tab=nota', '/settings?tab=tarif'];

/** Navigasi in-app ke `path`, memilih klik yang benar untuk lebar saat ini. */
async function gotoInApp(page, path, w) {
  // Tab di dalam halaman (mis. /settings?tab=nota) bukan tautan menu. Mendorong
  // riwayat TIDAK berguna: SettingsPage membaca ?tab= hanya saat dipasang, jadi
  // pushState membiarkan tab pertama (Usaha) terbuka dan probe mengukur halaman
  // yang salah (terbukti 24 Nov 2026, L-67). Klik chip tabnya; halaman Pengaturan
  // sudah terbuka karena '/settings' mendahului di PAGES. Reload akan mengunci
  // ulang ke layar PIN.
  if (path.includes('?')) {
    const tab = new URLSearchParams(path.split('?')[1]).get('tab');
    const label = { nota: 'Nota & Struk', tarif: 'Tarif' }[tab];
    await page.locator('main [role="group"] button', { hasText: new RegExp(`^${label}$`) }).first().click();
    return;
  }
  if (w > 1024) {
    await page.locator(`aside nav[aria-label="Navigasi utama"] a[href="${path}"]`).first().click();
    return;
  }
  if (w > 720) {
    await page.locator('button[aria-label="Menu"]').click();
    await page.waitForTimeout(250);
    await page.locator(`aside nav[aria-label="Navigasi utama"] a[href="${path}"]`).first().click();
    return;
  }
  const primary = page.locator(`nav[aria-label="Navigasi utama seluler"] a[href="${path}"]`).first();
  if (await primary.count()) {
    await primary.click();
    return;
  }
  // Bukan nama tombol: di /services ada juga "Filter lainnya" (strict mode gagal).
  await page.locator('button[aria-controls="mobile-more-sheet"]').click();
  await page.waitForTimeout(250);
  await page.locator(`#mobile-more-sheet a[href="${path}"]`).first().click();
}

function probe() {
  const d = document.documentElement;
  const vw = d.clientWidth;
  const out = { vw, docOver: d.scrollWidth - vw, scrollers: [], offenders: [], tiny: [] };

  const nama = (el) => {
    const c = typeof el.className === 'string' ? el.className : '';
    return el.tagName.toLowerCase() + '.' + (c.replace(/_[A-Za-z0-9]{5,}_[A-Za-z0-9]+/g, '').trim().split(/\s+/)[0]
      || c.split(/\s+/)[0] || '');
  };

  // Elemen yang benar-benar bisa di-scroll ke samping.
  for (const el of document.querySelectorAll('body *')) {
    const st = getComputedStyle(el);
    if (!['auto', 'scroll'].includes(st.overflowX)) continue;
    const over = el.scrollWidth - el.clientWidth;
    if (over > 1) out.scrollers.push({ el: nama(el), over, snap: st.scrollSnapType !== 'none' });
  }

  // Elemen yang menonjol keluar viewport (penyebab scroll dokumen).
  if (out.docOver > 1) {
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 2) {
        out.offenders.push({ el: nama(el), right: Math.round(r.right), w: Math.round(r.width) });
        if (out.offenders.length >= 6) break;
      }
    }
  }

  // Target sentuh di bawah 40px (pedoman minimum yang wajar untuk jari).
  for (const el of document.querySelectorAll('button, a[href], [role=button]')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (r.height < 40 || r.width < 32)) {
      out.tiny.push({ el: nama(el), h: Math.round(r.height), w: Math.round(r.width),
        teks: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20) });
    }
  }
  out.tiny = out.tiny.slice(0, 6);
  return out;
}

// PW_CHROMIUM: jalur Chromium lain bila versi bawaan @playwright/test tidak terpasang (mis. container cloud).
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);
const rows = [];
for (const w of WIDTHS) {
  const page = await browser.newPage({
    viewport: { width: w, height: 900 }, deviceScaleFactor: 2, hasTouch: true, isMobile: MOBILE,
  });
  // Nuara hanya bertema terang (DBD P9.5); probe FixMaster lama memaksa tema gelap di sini (dibuang L-83).
  await page.goto(`${BASE}/demo`, { waitUntil: 'networkidle' });
  await page.waitForSelector('a[href="/services"]', { timeout: 20000 });
  await page.waitForTimeout(500);
  for (const p of PAGES) {
    await gotoInApp(page, p, w);
    // Tunggu tautan menu halaman itu aktif: dulu 800 ms saja, dan sekali-sekali /services terukur
    // dengan isi Beranda yang belum berganti (audit 2 Des 2026). Tab Pengaturan tak punya tautan menu.
    if (!p.includes('?')) {
      await page
        .waitForFunction((path) => !!document.querySelector(`a[href="${path}"][aria-current="page"]`), p, { timeout: 5000 })
        .catch(() => console.log(`${w} ${p.padEnd(12)} (tautan aktif tak terlihat, diukur setelah jeda)`));
    }
    await page.waitForTimeout(800);
    const r = await page.evaluate(probe);
    rows.push({ w, page: p, ...r });
    const bits = [];
    if (r.docOver > 1) bits.push(`DOC+${r.docOver} [${r.offenders.map((o) => o.el).join(', ')}]`);
    for (const s of r.scrollers) bits.push(`${s.snap ? 'carousel' : 'SCROLL-X'} ${s.el}+${s.over}`);
    if (bits.length) console.log(`${w} ${p.padEnd(12)} ${bits.join('  ')}`);
  }
  await page.close();
  console.log(`--- ${w}px selesai`);
}
writeFileSync('scripts/shots/mobile-report.json', JSON.stringify(rows, null, 2));
await browser.close();
console.log('done');
