import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TrackingPage } from './features/tracking/TrackingPage';
import { trackHostRoutes } from './app/trackRoutes';
import { initSettings } from './stores/settings';
import { installPreloadErrorRecovery } from './lib/lazyChunk';
import { registerServiceWorker } from './lib/sw-register';
import './styles/app.css';

// Titik masuk host lacak (L-89): hanya yang dibutuhkan halaman lacak. Tidak ada sesi login, klien
// Supabase, zoom aplikasi, atau Vercel Analytics di sini; pertanyaan ke server sudah dimulai di main.tsx.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60_000, refetchOnWindowFocus: false } },
});
const router = createBrowserRouter(trackHostRoutes(<TrackingPage />));

export function mount(): void {
  initSettings();
  installPreloadErrorRecovery();
  registerServiceWorker();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary root>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
