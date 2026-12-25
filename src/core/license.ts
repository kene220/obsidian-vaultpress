import type { LicenseState } from './types';

export const LICENSE_API_BASE = 'https://license.veylunex.com';
export const PRODUCT_SLUG = 'c3-vaultpress';
export const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

export function createEmptyLicenseState(): LicenseState {
  const randomId = `vp-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
  return {
    active: false,
    licenseKey: '',
    planTier: 'free',
    deviceId: randomId,
  };
}

export function isProActive(state: LicenseState, nowMs = Date.now()): boolean {
  if (!state.active || !state.licenseKey) return false;
  if (state.graceUntil && nowMs > state.graceUntil) return false;
  return state.planTier === 'solo' || state.planTier === 'team';
}

export async function activateLicense(
  licenseKey: string,
  current: LicenseState,
  deviceLabel = 'Obsidian',
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; state: LicenseState } | { ok: false; error: string }> {
  const cleanKey = licenseKey.trim().toUpperCase();
  if (!cleanKey) return { ok: false, error: 'Please enter a license key.' };

  const res = await fetchImpl(`${LICENSE_API_BASE}/v1/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      licenseKey: cleanKey,
      productSlug: PRODUCT_SLUG,
      deviceId: current.deviceId,
      deviceLabel,
    }),
  });
  const data = (await res.json()) as {
    valid?: boolean;
    error?: string;
    planTier?: 'solo' | 'team';
    offlineGrant?: string;
    graceDays?: number;
    devicesUsed?: number;
    maxDevices?: number;
  };
  if (!res.ok || !data.valid) {
    return { ok: false, error: data.error || 'License activation failed.' };
  }

  const now = Date.now();
  return {
    ok: true,
    state: {
      active: true,
      licenseKey: cleanKey,
      planTier: data.planTier ?? 'solo',
      deviceId: current.deviceId,
      offlineGrant: data.offlineGrant,
      graceUntil: now + (data.graceDays ?? 14) * 24 * 60 * 60 * 1000,
      devicesUsed: data.devicesUsed,
      maxDevices: data.maxDevices,
      lastVerifiedAt: now,
    },
  };
}

export async function verifyLicenseWithOfflineGrace(
  current: LicenseState,
  fetchImpl: typeof fetch = fetch
): Promise<{ valid: boolean; state: LicenseState; offline?: boolean; error?: string }> {
  if (!current.licenseKey || !current.active) {
    return { valid: false, state: current };
  }
  try {
    const res = await fetchImpl(`${LICENSE_API_BASE}/v1/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: current.licenseKey,
        productSlug: PRODUCT_SLUG,
        deviceId: current.deviceId,
      }),
    });
    const data = (await res.json()) as {
      valid?: boolean;
      error?: string;
      planTier?: 'solo' | 'team';
      offlineGrant?: string;
      graceDays?: number;
    };
    if (res.status === 403 || res.status === 404 || !data.valid) {
      return {
        valid: false,
        state: {
          ...current,
          active: false,
          planTier: 'free',
          offlineGrant: undefined,
          graceUntil: undefined,
        },
        error: data.error || 'License is no longer active.',
      };
    }
    const now = Date.now();
    return {
      valid: true,
      state: {
        ...current,
        active: true,
        planTier: data.planTier ?? current.planTier,
        offlineGrant: data.offlineGrant ?? current.offlineGrant,
        graceUntil: now + (data.graceDays ?? 14) * 24 * 60 * 60 * 1000,
        lastVerifiedAt: now,
      },
    };
  } catch {
    // Offline fallback: honor cached 14-day grace window
    const stillValid = Boolean(current.graceUntil && Date.now() <= current.graceUntil);
    return { valid: stillValid, state: current, offline: true };
  }
}

export async function deactivateLicense(
  current: LicenseState,
  fetchImpl: typeof fetch = fetch
): Promise<LicenseState> {
  if (current.licenseKey) {
    try {
      await fetchImpl(`${LICENSE_API_BASE}/v1/deactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseKey: current.licenseKey,
          productSlug: PRODUCT_SLUG,
          deviceId: current.deviceId,
        }),
      });
    } catch {
      // Allow local reset even when offline
    }
  }
  return {
    active: false,
    licenseKey: '',
    planTier: 'free',
    deviceId: current.deviceId,
  };
}
