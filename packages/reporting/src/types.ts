export interface ReportBranding {
  company?: string;
  logoText?: string;
  clientName?: string;
  projectName: string;
  version?: string;
  reportDate: string;
  preparedBy?: string;
}

export interface ReportMetrics {
  filesAnalysed: number | null;
  directories: number | null;
  technologies: string[];
  routes: number | null;
  testRuns: Array<{ kind: string; status: string; counts: Record<string, number>; durationMs: number | null; environment: string | null; startedAt: string | null }>;
  failingCases: Array<{ run: string; name: string; error: string | null; durationMs: number | null }>;
  screenshots: Array<{ name: string; url: string }>;
  videos: Array<{ name: string; url: string; bytes: number }>;
  findings: Array<{ code: string; title: string; severity: string }>;
  /** Measurements that were never taken stay null and render as "not measured". */
  performance: { slowestTestMs: number | null; slowestTestName: string | null; totalRunMs: number | null };
}

export interface ReportSections {
  executiveSummary: string[];
  recommendations: string[];
  deliveryReadiness: { status: 'READY' | 'NOT_READY' | 'UNKNOWN'; reasons: string[] };
}
