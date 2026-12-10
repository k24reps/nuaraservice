import type { ReactNode } from 'react';
import { RouteError } from './RouteError';

/**
 * Rute host lacak (`VITE_TRACK_ORIGIN`, PRD F-04.1, L-83): HANYA halaman lacak. `/<kode>` adalah alamat QR
 * nota; `/t/<kode>` ikut terbuka supaya link lama tetap jalan. Alamat lain (`/`, `/masuk`, ...) dijawab
 * sebagai link tidak aktif (AFD 396), bukan dasbor atau layar masuk. Rute dibuat dari elemen yang
 * diberikan pemanggil: titik masuk lacak memuat halamannya langsung, bukan lewat chunk lazy.
 */
export function trackHostRoutes(element: ReactNode) {
  return [
    { path: '/t/:code', errorElement: <RouteError />, element },
    { path: '/:code', errorElement: <RouteError />, element },
    { path: '*', errorElement: <RouteError />, element },
  ];
}
