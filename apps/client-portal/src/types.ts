export type Lang = 'en' | 'ar';

export interface PortalPayload {
  portal: {
    id: string;
    title: string;
    companyName: string | null;
    accentColor: string;
    introduction: string | null;
    features: Array<{ title: string; description: string }>;
    deliveryNotes: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    locale: string;
    theme: string;
    logoUrl: string | null;
    publishedAt: string | null;
    expiresAt: string | null;
  };
  project: { name: string; summary: string | null; type: string; technologyTags: string[] };
  files: Array<{
    id: string;
    section: 'screenshots' | 'videos' | 'documentation' | 'reports';
    label: string;
    mimeType: string;
    byteSize: number;
    sha256: string;
    url: string;
  }>;
}

export interface PortalTour {
  tourId: string;
  versionId: string;
  name: string;
  mode: 'LIVE' | 'SANDBOX' | 'RECORDED';
  defaultLocale: Lang;
  stepCount: number;
  durationMs: number;
  publishedAt: string;
}

export interface PortalTourConfig {
  tourId: string;
  versionId: string;
  name: string;
  mode: 'LIVE' | 'SANDBOX' | 'RECORDED';
  defaultLocale: Lang;
  steps: Array<{ id: string; position: number; title: Record<string, string>; description: Record<string, string> | null }>;
}
