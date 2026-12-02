import type { PlanType, Role } from '@/data/types';

/*
 * Nuara Dashboard adalah satu workshop tanpa paket atau harga (migrasi 0105): semua
 * modul, pengguna, dan cabang tersedia. Enum plan_type di Postgres tetap ada karena
 * warisan skema FixMaster ('free','standard','enterprise','trial','suspended'); toko
 * Nuara dibuat 'standard', dan hanya 'suspended' yang bermakna (server menolak semua
 * penulisan). Tidak ada jalur di aplikasi ini yang menyetelnya.
 */

/** Toko berstatus 'suspended': server menolak semua penulisan. */
export function isSuspended(plan: PlanType | null | undefined): boolean {
  return plan === 'suspended';
}

/**
 * Role-based permissions.
 *
 * Mirrors the server's RLS boundary (migration 0016):
 *   - manager (owner/admin): operational + financial READ + reports.
 *   - owner ONLY: billing/saldo + managing the owner role + deleting tickets.
 *   - karyawan: scoped operational writes; NO financial visibility.
 * The server is the real enforcer; this keeps the UI from showing controls
 * that would just fail.
 */
export function roleAllows(role: Role, action: string): boolean {
  const matrix: Record<Role, string[]> = {
    owner: ['*'],
    admin: [
      'services.write', 'customers.write', 'pos.sell', 'inventory.write',
      'suppliers.write', 'tasks.complete', 'attendance.write',
      'finance.view',
    ],
    karyawan: ['services.write', 'pos.sell', 'tasks.complete', 'attendance.self'],
  };
  const allowed = matrix[role];
  return allowed.includes('*') || allowed.includes(action);
}

/** Manager = owner or admin. Matches the server's is_org_manager(). */
export function isManager(role: Role): boolean {
  return role === 'owner' || role === 'admin';
}

/** Owner-only capabilities (billing, managing the owner role). */
export function isOwner(role: Role): boolean {
  return role === 'owner';
}
