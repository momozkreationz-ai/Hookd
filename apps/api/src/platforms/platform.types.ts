export type CreatorPlatform = 'YOUTUBE' | 'TIKTOK' | 'INSTAGRAM';
export type PlatformCapability = 'PROFILE_READ' | 'OWNED_MEDIA_READ' | 'OWNED_MEDIA_INSIGHTS' | 'AUDIENCE_INSIGHTS' | 'PUBLISH_MEDIA';
export type PlatformCapabilityState = 'SUPPORTED' | 'PERMISSION_REQUIRED' | 'UNAVAILABLE' | 'NOT_APPLICABLE';
export type PlatformIntegrationState = 'CONNECTED' | 'AVAILABLE' | 'NOT_CONFIGURED' | 'APP_REVIEW_REQUIRED' | 'NOT_IMPLEMENTED';

export interface PlatformDescriptor {
  platform: CreatorPlatform;
  displayName: string;
  state: PlatformIntegrationState;
  implemented: boolean;
  capabilities: PlatformCapability[];
  unavailableCapabilities: PlatformCapability[];
  capabilityStates: Partial<Record<PlatformCapability, PlatformCapabilityState>>;
  explanation: string;
}

export const PLATFORM_CAPABILITY_CATALOG: Record<CreatorPlatform, Omit<PlatformDescriptor, 'state' | 'explanation' | 'capabilityStates'>> = {
  YOUTUBE: {
    platform: 'YOUTUBE', displayName: 'YouTube', implemented: true,
    capabilities: ['PROFILE_READ', 'OWNED_MEDIA_READ', 'OWNED_MEDIA_INSIGHTS', 'AUDIENCE_INSIGHTS'],
    unavailableCapabilities: ['PUBLISH_MEDIA'],
  },
  TIKTOK: {
    platform: 'TIKTOK', displayName: 'TikTok', implemented: false,
    capabilities: [],
    unavailableCapabilities: ['PROFILE_READ', 'OWNED_MEDIA_READ', 'OWNED_MEDIA_INSIGHTS', 'AUDIENCE_INSIGHTS', 'PUBLISH_MEDIA'],
  },
  INSTAGRAM: {
    platform: 'INSTAGRAM', displayName: 'Instagram', implemented: false,
    capabilities: [],
    unavailableCapabilities: ['PROFILE_READ', 'OWNED_MEDIA_READ', 'OWNED_MEDIA_INSIGHTS', 'AUDIENCE_INSIGHTS', 'PUBLISH_MEDIA'],
  },
};
