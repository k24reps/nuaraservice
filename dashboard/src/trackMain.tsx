import './i18n/trackBase';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TrackingPage } from './features/tracking/TrackingPage';
import { initSettings } from './stores/settings';
import { installPreloadErrorRecovery } from './lib/lazyChunk';
import { registerServiceWorker } from './lib/sw-register';
import './styles/app.css';

// Titik masuk host lacak (L-89, L-91): hanya yang dibutuhkan halaman lacak. Tidak ada sesi login, klien
// Supabase, zoom aplikasi, router, atau kamus penuh di sini (kamus kecil: i18n/trackBase); pertanyaan ke
// server sudah dimulai di main.tsx. Alamat dibaca halamannya sendiri (lib/trackLocation).
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60_000, refetchOnWindowFocus: false } },
});

export function mount(): void {
  initSettings();
  installPreloadErrorRecovery();
  registerServiceWorker();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary root>
        <QueryClientProvider client={queryClient}>
          <TrackingPage />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
