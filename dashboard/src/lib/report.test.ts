import { describe, it, expect, vi, afterEach } from 'vitest';
import { reportError, setErrorReporter, initErrorTracking, scrubUrl, scrubEvent, scrubBreadcrumb, type ErrorReporter } from './report';

afterEach(() => {
  // Restore the default console reporter between tests.
  setErrorReporter((err, ctx) => console.error('[FixMaster] Unhandled error:', err, ctx ?? {}));
  vi.restoreAllMocks();
});

describe('reportError', () => {
  it('forwards Error instances to the active reporter with context', () => {
    const spy: ErrorReporter = vi.fn();
    setErrorReporter(spy);
    const err = new Error('boom');
    reportError(err, { source: 'route' });
    expect(spy).toHaveBeenCalledWith(err, { source: 'route' });
  });

  it('wraps non-Error values in an Error', () => {
    const spy = vi.fn();
    setErrorReporter(spy);
    reportError('just a string');
    const [passed] = spy.mock.calls[0];
    expect(passed).toBeInstanceOf(Error);
    expect((passed as Error).message).toBe('just a string');
  });

  it('never throws even if the reporter throws', () => {
    setErrorReporter(() => {
      throw new Error('reporter failed');
    });
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => reportError(new Error('x'))).not.toThrow();
    expect(consoleSpy).toHaveBeenCalled();
  });
});

describe('initErrorTracking', () => {
  it('is a no-op when VITE_SENTRY_DSN is unset (keeps the active reporter)', () => {
    // No DSN in the test env → must not load the SDK, swap the reporter, or throw.
    const spy: ErrorReporter = vi.fn();
    setErrorReporter(spy);
    expect(() => initErrorTracking()).not.toThrow();
    // The reporter we set is still the active one (Sentry never took over).
    reportError(new Error('still mine'));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('penyaring Sentry (L-83)', () => {
  it('kode lacak di jalur diganti, query string dan fragmen dibuang', () => {
    expect(scrubUrl('https://app.nuaraservice.my.id/t/7K3M9QXR2D')).toBe('https://app.nuaraservice.my.id/t/[kode]');
    expect(scrubUrl('https://lacak.nuaraservice.my.id/7K3M9QXR2D')).toBe('https://lacak.nuaraservice.my.id/[kode]');
    expect(scrubUrl('https://x.supabase.co/rest/v1/services?select=*&customer_name=ilike.*Budi*')).toBe(
      'https://x.supabase.co/rest/v1/services',
    );
    expect(scrubUrl('/services/50000000-0000-4000-8000-000000000001#log')).toBe('/services/50000000-0000-4000-8000-000000000001');
  });

  it('event: URL permintaan disaring, query string, cookie, dan header dibuang; remah ikut disaring', () => {
    const out = scrubEvent({
      request: { url: 'https://app.test/t/7K3M9QXR2D?x=1', query_string: 'x=1', cookies: 'a', headers: { a: 'b' } },
      breadcrumbs: [{ data: { url: 'https://x.supabase.co/rest/v1/rpc/service_ids_by_phone?p=0812', method: 'POST' } }],
    });
    expect(out.request).toEqual({ url: 'https://app.test/t/[kode]' });
    expect(out.breadcrumbs?.[0].data).toEqual({ url: 'https://x.supabase.co/rest/v1/rpc/service_ids_by_phone', method: 'POST' });
  });

  it('remah navigasi (from/to) disaring', () => {
    expect(scrubBreadcrumb({ data: { from: '/t/7K3M9QXR2D', to: '/services?q=0812' } }).data).toEqual({ from: '/t/[kode]', to: '/services' });
  });
});

