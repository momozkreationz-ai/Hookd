import { CreatorPlatform } from '@prisma/client';

export const CANONICAL_METRICS = [
  'VIEWS', 'LIKES', 'COMMENTS', 'SHARES', 'SAVES', 'REACH', 'IMPRESSIONS',
] as const;

export type CanonicalMetric = typeof CANONICAL_METRICS[number];

export interface NormalizedMetric {
  value: number | null;
  available: boolean;
  unavailableReason?: 'NOT_RETURNED_BY_SOURCE' | 'NOT_GRANTED_BY_PERMISSION' | 'NOT_APPLICABLE' | 'INVALID_SOURCE_VALUE';
}

export interface NormalizedMetricSnapshot {
  platform: CreatorPlatform;
  capturedAt: string;
  sourceVersion?: string;
  metrics: Record<CanonicalMetric, NormalizedMetric>;
  provenance: {
    source: CreatorPlatform;
    sourceVersion?: string;
    capturedAt: string;
  };
}

const finiteNonNegative = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/**
 * Converts provider metrics into a stable cross-platform shape.
 * Missing or invalid provider values stay unavailable; they are never coerced to zero.
 */
export function normalizeMetricSnapshot(
  platform: CreatorPlatform,
  raw: Partial<Record<CanonicalMetric, unknown>>,
  options: { capturedAt?: Date; sourceVersion?: string; permissionDenied?: CanonicalMetric[] } = {},
): NormalizedMetricSnapshot {
  const capturedAt = (options.capturedAt ?? new Date()).toISOString();
  const denied = new Set(options.permissionDenied ?? []);
  const metrics = Object.fromEntries(CANONICAL_METRICS.map((key) => {
    if (denied.has(key)) return [key, { value: null, available: false, unavailableReason: 'NOT_GRANTED_BY_PERMISSION' }];
    if (!(key in raw) || raw[key] === undefined || raw[key] === null) {
      return [key, { value: null, available: false, unavailableReason: 'NOT_RETURNED_BY_SOURCE' }];
    }
    const value = finiteNonNegative(raw[key]);
    return value === null
      ? [key, { value: null, available: false, unavailableReason: 'INVALID_SOURCE_VALUE' }]
      : [key, { value, available: true }];
  })) as Record<CanonicalMetric, NormalizedMetric>;

  return {
    platform,
    capturedAt,
    ...(options.sourceVersion ? { sourceVersion: options.sourceVersion } : {}),
    metrics,
    provenance: {
      source: platform,
      ...(options.sourceVersion ? { sourceVersion: options.sourceVersion } : {}),
      capturedAt,
    },
  };
}
