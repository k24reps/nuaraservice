import { Suspense } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { AuthGate } from './AuthGate';
import { AuthSplash } from './AuthSplash';
import { appChildRoutes } from './appChildRoutes';
import { RouteError } from './RouteError';
import { lazyChunk } from '@/lib/lazyChunk';
import { isTrackHost } from '@/lib/trackHost';

// Route pages and the authenticated shell are code-split. Signed-out visitors
// do not download AppLayout.
const AppLayout = lazyChunk(() =>
  import('@/components/layout/AppLayout').then((module) => ({ default: module.AppLayout })),
);
const TrackingPage = lazyChunk(() =>
  import('@/features/tracking/TrackingPage').then((m) => ({ default: m.TrackingPage })),
);
const ResetPasswordPage = lazyChunk(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);

const trackingElement = (
  <Suspense fallback={null}>
    <TrackingPage />
  </Suspense>
);

/**
 * Host lacak (`VITE_TRACK_ORIGIN`, PRD F-04.1, L-83): HANYA halaman lacak. `/<kode>` adalah alamat QR nota;
 * `/t/<kode>` ikut terbuka supaya link lama tetap jalan. Alamat lain (`/`, `/masuk`, ...) dijawab sebagai
 * link tidak aktif (AFD 396), bukan dasbor atau layar masuk.
 */
const trackHostRoutes = [
  { path: '/t/:code', errorElement: <RouteError />, element: trackingElement },
  { path: '/:code', errorElement: <RouteError />, element: trackingElement },
  { path: '*', errorElement: <RouteError />, element: trackingElement },
];

const appRoutes = [
  {
    // Alamat pendek di QR nota: kode lacak acak per tiket (migrasi 0100). Alamat nomor urut
    // `/track?org=&no=` dihapus di L-83 (P31.2).
    path: '/t/:code',
    errorElement: <RouteError />,
    element: trackingElement,
  },
  {
    // Password recovery landing (email link target). Public — outside AuthGate
    // — so supabase-js can parse the recovery token and authorize the update.
    path: '/reset-password',
    errorElement: <RouteError />,
    element: (
      <Suspense fallback={null}>
        <ResetPasswordPage />
      </Suspense>
    ),
  },
  {
    path: '/',
    errorElement: <RouteError />,
    element: (
      <AuthGate>
        <Suspense fallback={<AuthSplash />}>
          <AppLayout />
        </Suspense>
      </AuthGate>
    ),
    children: appChildRoutes,
  },
];

export const router = createBrowserRouter(isTrackHost() ? trackHostRoutes : appRoutes);
