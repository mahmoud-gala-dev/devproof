import type { DependencyHit, Finding, RouteHit, TechnologyHit } from '@devproof/project-analyzer';

export type DocumentCategory = 'TECHNICAL' | 'FUNCTIONAL' | 'DEVELOPER' | 'CLIENT';

export interface GeneratedDocument {
  category: DocumentCategory;
  title: string;
  markdown: string;
  /** Sections that are template text rather than data read from the repository. */
  templateSections: string[];
}

export interface AnalysisFacts {
  generatedAt: string;
  technologies: TechnologyHit[];
  dependencies: DependencyHit[];
  scripts: Record<string, string>;
  routes: RouteHit[];
  pages: string[];
  verifiedFindings: Finding[];
  inferredFindings: Finding[];
  stats: { files: number; directories: number; truncated: boolean; skipped: string[] };
  limits: string[];
  structureTop: Array<{ name: string; type: string; children: number }>;
}

export interface DocumentSource {
  projectName: string;
  projectType: string;
  analysis: AnalysisFacts;
  screenshots: Array<{ name: string; url: string }>;
}
