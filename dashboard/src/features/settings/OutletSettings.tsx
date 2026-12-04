import { useState } from 'react';
import { Archive, ArchiveRestore, Check, Info, LoaderCircle, MapPin, Plus, Store, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { EmptyValue } from '@/components/ui/EmptyValue';
import { Badge } from '@/components/dens/badge';
import { Button } from '@/components/dens/button';
import { ConfirmDialog } from '@/components/dens/confirm-dialog';
import { EmptyState } from '@/components/dens/empty-state';
import { Field } from '@/components/dens/field';
import { Input } from '@/components/dens/input';
import { TextInput } from '@/components/dens/text-input';
import { repository } from '@/data';
import { isSupabaseConfigured, setOutletArchived } from '@/data/supabase-client';
import { invalidateCollection } from '@/hooks/useCollection';
import { getCurrentPosition } from '@/lib/geo';
import { newId } from '@/lib/id';
import { interpolate } from '@/lib/business/notify';
import { ATTENDANCE_RADIUS_M, hasGeofence } from '@/lib/business/attendance';
import { useT } from '@/i18n';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';
import type { Outlet } from '@/data/types';
import { SettingsCard, SettingsSection } from './settingsUi';

const Spinner = () => <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />;

/** Tab Outlet (L-66): daftar cabang dan pagar lokasi absensi (geofence). */
export function OutletSettings({ outlets }: { outlets: Outlet[] }) {
  const t = useT();
  const active = outlets.filter((o) => !o.archivedAt);
  const archived = outlets.filter((o) => !!o.archivedAt);
  const orgId = useSessionStore((s) => s.org?.id ?? '');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [adding, setAdding] = useState(false);

  const add = async () => {
    if (!name.trim()) return toast.error(t('settingsPage.namaOutletWajibDiisi'));
    if (adding) return;
    setAdding(true);
    const now = new Date().toISOString();
    try {
      await repository.put('outlets', {
        id: newId(),
        orgId,
        outletId: null,
        name: name.trim(),
        address: address.trim(),
        isPrimary: outlets.length === 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      toast.success(t('settingsPage.outletDitambahkan'));
      setName('');
      setAddress('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('settingsPage.outletAddFailed'));
    } finally {
      setAdding(false);
    }
  };
  return (
    <SettingsSection>
      <SettingsCard icon={<Store aria-hidden />} title={t('settingsPage.outletCabang')}>
        {active.length === 0 ? (
          <EmptyState
            icon={<Store aria-hidden />}
            title={t('settingsPage.belumAdaOutletTambahan')}
            description={t('settingsPage.outletUtamaDigunakanSecara')}
          />
        ) : (
          <ul>
            {active.map((o) => (
              <OutletRow key={o.id} outlet={o} />
            ))}
          </ul>
        )}
        {archived.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t('settingsPage.cabangArsipJudul')}
            </h3>
            <ul>
              {archived.map((o) => (
                <ArchivedOutletRow key={o.id} outlet={o} />
              ))}
            </ul>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-start gap-2">
          <div className="min-w-[140px] flex-1">
            <TextInput placeholder={t('settingsPage.namaOutlet')} aria-label={t('settingsPage.namaOutlet')} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="min-w-[140px] flex-1">
            <TextInput placeholder={t('settingsPage.alamat')} aria-label={t('settingsPage.alamat')} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <Button onClick={add} disabled={adding} aria-busy={adding || undefined}>
            {adding ? <Spinner /> : <Plus aria-hidden />}
            {t('settingsPage.tambah')}
          </Button>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}

/** Arsipkan atau pulihkan cabang: RPC di cloud (server memeriksa tiket terbuka dan saldo), tulis langsung di mode lokal. */
function useOutletArchive(outlet: Outlet) {
  const queryClient = useQueryClient();
  const activeOutletId = useSessionStore((s) => s.activeOutletId);
  const setActiveOutlet = useSessionStore((s) => s.setActiveOutlet);
  return async (archived: boolean) => {
    if (isSupabaseConfigured) {
      await setOutletArchived(outlet.id, archived);
      invalidateCollection(queryClient, 'outlets');
    } else {
      const now = new Date().toISOString();
      await repository.put('outlets', { ...outlet, archivedAt: archived ? now : null, updatedAt: now });
    }
    if (archived && activeOutletId === outlet.id) setActiveOutlet(null);
  };
}

function ArchivedOutletRow({ outlet }: { outlet: Outlet }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const archive = useOutletArchive(outlet);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-dashed border-border py-3 last:border-b-0">
      <span className="grid size-[38px] shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground [&>svg]:size-4">
        <Archive aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <strong className="block text-sm font-semibold text-muted-foreground [overflow-wrap:anywhere]">{outlet.name}</strong>
        <small className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{outlet.address || <EmptyValue />}</small>
      </div>
      <Badge variant="secondary">{t('settingsPage.arsipLabel')}</Badge>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try {
            await archive(false);
            toast.success(t('settingsPage.cabangDipulihkan'));
          } catch (e) {
            toast.error(e instanceof Error ? e.message : t('settingsPage.restoreBranchFailed'));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <ArchiveRestore aria-hidden />}
        {t('settingsPage.pulihkanCabang')}
      </Button>
    </li>
  );
}

/**
 * One outlet row with an expandable location editor. Setting the workshop point turns on
 * GPS-verified attendance within the fixed 100 m radius (L-79); leaving it empty keeps attendance
 * saved but marked "lokasi tidak terverifikasi". "Gunakan lokasi saya" fills lat/lng from the
 * device GPS (the owner is expected to set it while physically at the outlet).
 */
function OutletRow({ outlet }: { outlet: Outlet }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [lat, setLat] = useState(outlet.lat != null ? String(outlet.lat) : '');
  const [lng, setLng] = useState(outlet.lng != null ? String(outlet.lng) : '');
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  // Nama & alamat cabang dulu tidak bisa diubah sama sekali setelah dibuat,
  // dan cabang yang tutup tidak bisa dihapus — keduanya menetap di semua
  // pemilih cabang selamanya.
  const [name, setName] = useState(outlet.name);
  const [address, setAddress] = useState(outlet.address ?? '');
  const [confirm, setConfirm] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const archive = useOutletArchive(outlet);

  const geofenceOn = hasGeofence(outlet);

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const pos = await getCurrentPosition();
      setLat(pos.lat.toFixed(6));
      setLng(pos.lng.toFixed(6));
      // Akurasi yang lebih lebar dari radius berarti titik ini bisa meleset
      // keluar pagar: dikatakan sekarang, bukan setelah absensi ditolak.
      if (pos.accuracyM > ATTENDANCE_RADIUS_M) {
        toast.warning(
          interpolate(t('settingsPage.gpsWide'), { acc: String(Math.round(pos.accuracyM)), radius: String(ATTENDANCE_RADIUS_M) }),
        );
      } else {
        toast.success(interpolate(t('settingsPage.locationFound'), { acc: String(Math.round(pos.accuracyM)) }));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('settingsPage.locationFailed'));
    } finally {
      setLocating(false);
    }
  };

  const save = async () => {
    const latN = lat.trim() === '' ? null : Number(lat);
    const lngN = lng.trim() === '' ? null : Number(lng);
    if (latN != null && (Number.isNaN(latN) || latN < -90 || latN > 90)) {
      return toast.error(t('settingsPage.latitudeTidakValid90'));
    }
    if (lngN != null && (Number.isNaN(lngN) || lngN < -180 || lngN > 180)) {
      return toast.error(t('settingsPage.longitudeTidakValid180'));
    }
    // Titik harus utuh: lintang tanpa bujur (atau sebaliknya) tak bisa dipakai memverifikasi apa pun.
    if ((latN == null) !== (lngN == null)) {
      return toast.error(t('settingsPage.titikHarusUtuh'));
    }
    if (!name.trim()) return toast.error(t('settingsPage.namaCabangWajibDiisi'));
    setBusy(true);
    try {
      await repository.put('outlets', {
        ...outlet,
        name: name.trim(),
        address: address.trim(),
        lat: latN,
        lng: lngN,
        geofenceRadiusM: latN != null && lngN != null ? ATTENDANCE_RADIUS_M : null,
        updatedAt: new Date().toISOString(),
      });
      toast.success(t('settingsPage.cabangDisimpan'));
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('settingsPage.geofenceFailed'));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await repository.put('outlets', {
        ...outlet,
        lat: null,
        lng: null,
        geofenceRadiusM: null,
        updatedAt: new Date().toISOString(),
      });
      setLat('');
      setLng('');
      toast.success(t('settingsPage.geofenceDimatikanAbsensiBebas'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('settingsPage.geofenceOffFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border-b border-dashed border-border py-3 first:pt-0 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid size-[38px] shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground [&>svg]:size-4">
          <Store aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <strong className="block text-sm font-semibold [overflow-wrap:anywhere]">{outlet.name}</strong>
          <small className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{outlet.address || <EmptyValue />}</small>
        </div>
        {geofenceOn && (
          <Badge variant="success">
            <MapPin aria-hidden />
            {ATTENDANCE_RADIUS_M} m
          </Badge>
        )}
        {outlet.isPrimary && <Badge>{t('settingsPage.utama')}</Badge>}
        <Button variant="outline" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <MapPin aria-hidden />
          {open ? t('settingsPage.tutup') : t('settingsPage.geofence')}
        </Button>
      </div>

      {open && (
        /* Sejajar dengan nama (38px avatar + 12px jarak = 50px); rata kiri di wadah sempit. */
        <div className="mt-2 ml-[50px] flex flex-col gap-3 rounded-xl bg-surface p-3 ring-1 ring-border/60 @max-[561px]/settings:ml-0">
          <div className={ROW2}>
            <Field label={t('settingsPage.namaCabang')}>
              <TextInput value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label={t('settingsPage.alamat')}>
              <TextInput value={address} onChange={(e) => setAddress(e.target.value)} />
            </Field>
          </div>
          <p className="flex items-start gap-2 text-sm leading-normal text-muted-foreground [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0">
            <Info aria-hidden />
            <span>
              {interpolate(t('settingsPage.titikHint'), { radius: String(ATTENDANCE_RADIUS_M) })}
              {!geofenceOn && <strong className="block font-semibold text-warning-foreground">{t('settingsPage.titikKosong')}</strong>}
            </span>
          </p>
          <div className={ROW3}>
            <Field label={t('settingsPage.latitude')}>
              <Input inputMode="decimal" className={NUM} placeholder="-6.200000" value={lat} onChange={(e) => setLat(e.target.value)} />
            </Field>
            <Field label={t('settingsPage.longitude')}>
              <Input inputMode="decimal" className={NUM} placeholder="106.816666" value={lng} onChange={(e) => setLng(e.target.value)} />
            </Field>
            <Field label={t('settingsPage.radiusM')}>
              <Input className={NUM} value={`${ATTENDANCE_RADIUS_M} m`} readOnly aria-readonly="true" />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={useMyLocation} disabled={locating} aria-busy={locating || undefined}>
              {locating ? <Spinner /> : <MapPin aria-hidden />}
              {t('settingsPage.gunakanLokasiSaya')}
            </Button>
            <span className="flex-1" />
            {!outlet.isPrimary && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmArchive(true)} disabled={busy}>
                <Archive aria-hidden />
                {t('settingsPage.arsipkanCabang')}
              </Button>
            )}
            {!outlet.isPrimary && (
              <Button variant="ghost" size="sm" onClick={() => setConfirm(true)} disabled={busy}>
                <Trash2 aria-hidden />
                {t('settingsPage.hapusCabang')}
              </Button>
            )}
            {geofenceOn && (
              <Button variant="ghost" size="sm" onClick={clear} disabled={busy}>
                {t('settingsPage.matikan')}
              </Button>
            )}
            <Button size="sm" onClick={save} disabled={busy} aria-busy={busy || undefined}>
              {busy ? <Spinner /> : <Check aria-hidden />}
              {t('settingsPage.simpan')}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmArchive}
        title={t('settingsPage.arsipkanCabang2')}
        message={interpolate(t('settingsPage.arsipkanCabangPesan'), { name: outlet.name })}
        confirmLabel={t('settingsPage.arsipkan')}
        loading={busy}
        onConfirm={async () => {
          if (busy) return;
          setConfirmArchive(false);
          setBusy(true);
          try {
            await archive(true);
            toast.success(t('settingsPage.cabangDiarsipkan'));
          } catch (e) {
            toast.error(e instanceof Error ? e.message : t('settingsPage.archiveBranchFailed'));
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setConfirmArchive(false)}
      />

      <ConfirmDialog
        open={confirm}
        title={t('settingsPage.hapusCabang2')}
        message={`"${outlet.name}" akan dihapus. Hanya bisa dihapus bila belum pernah dipakai transaksi, absensi, kas, atau penugasan anggota. Cabang utama tidak bisa dihapus.`}
        confirmLabel={t('settingsPage.hapus')}
        danger
        loading={busy}
        onConfirm={async () => {
          if (busy) return;
          setConfirm(false);
          setBusy(true);
          try {
            await repository.remove('outlets', outlet.id);
            toast.success(t('settingsPage.cabangDihapus'));
          } catch (e) {
            toast.error(e instanceof Error ? e.message : t('settingsPage.branchDeleteFailed'));
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setConfirm(false)}
      />
    </li>
  );
}

// Dua kolom (nama, alamat) dan tiga kolom (lintang, bujur, radius 120px); satu kolom di wadah sempit (FixMaster: @media 768px).
const ROW2 = 'grid grid-cols-2 gap-3 @max-[561px]/settings:grid-cols-1';
const ROW3 = 'grid grid-cols-[1fr_1fr_120px] gap-3 @max-[561px]/settings:grid-cols-1';
// Koordinat dan radius juga mono.
const NUM = 'font-mono tabular-nums placeholder:font-sans';
