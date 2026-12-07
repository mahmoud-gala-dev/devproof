export type TechnologyCategory = 'FRAMEWORK' | 'LANGUAGE' | 'DATABASE' | 'TOOL' | 'STYLING';

export interface Evidence {
  file: string;
  line?: number;
  note?: string;
}

export interface TechnologyHit {
  name: string;
  category: TechnologyCategory;
  /** How sure the static evidence makes us: 1 means the manifest says so outright. */
  confidence: number;
  evidence: Evidence[];
}

export interface DependencyHit {
  name: string;
  version: string;
  dev: boolean;
  manifest: string;
}

export interface RouteHit {
  method: string;
  path: string;
  file: string;
  line: number;
  framework: string;
}

export type FindingSource = 'STATIC' | 'AI';
export type Severity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH';

export interface Finding {
  code: string;
  title: string;
  detail: string;
  severity: Severity;
  source: FindingSource;
  evidence: Evidence[];
}

export interface StructureNode {
  name: string;
  type: 'dir' | 'file';
  sizeBytes?: number;
  children?: StructureNode[];
}

export interface AnalysisReport {
  rootPath: string;
  generatedAt: string;
  mode: 'STATIC';
  durationMs: number;
  technologies: TechnologyHit[];
  dependencies: DependencyHit[];
  scripts: Record<string, string>;
  structure: StructureNode;
  routes: RouteHit[];
  pages: string[];
  /** Read from files: these are facts about the repository. */
  verifiedFindings: Finding[];
  /** Interpretations. Empty until an AI provider is enabled; never mixed with verified findings. */
  inferredFindings: Finding[];
  stats: { files: number; directories: number; truncated: boolean; skipped: string[] };
  /** What this analysis deliberately did not do. Shown in the UI, not hidden. */
  limits: string[];
}

export interface AnalyzeOptions {
  rootPath: string;
  maxDepth?: number;
  maxFiles?: number;
  includeHidden?: boolean;
}
