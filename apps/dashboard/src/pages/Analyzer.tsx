import { useQuery } from '@tanstack/react-query';
import { Boxes } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { Paginated } from '../lib/types';
import { AnalysisPanel } from '../components/projects/AnalysisPanel';
import { Card, CardContent } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ProjectRow {
  id: string;
  name: string;
}

/**
 * The analyzer over any project. AnalysisPanel already does the work on the
 * project page; this page only adds the project picker, so the same view exists
 * without hunting for a project first.
 */
export function AnalyzerPage(): JSX.Element {
  const { t } = useI18n();
  const [selected, setSelected] = useState('');

  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'analyzer'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });

  const projectId = selected || projects.data?.items[0]?.id || '';

  // Analysis reads files on the agent machine, so the job needs the project's
  // local folder. Without it the agent rejects the payload as BLOCKED.
  const project = useQuery<{ sources: Array<{ kind: string; locator: string }> }>({
    queryKey: ['project', projectId, 'sources'],
    queryFn: () => api.get(`/projects/${projectId}`),
    enabled: Boolean(projectId),
  });

  if (projects.isLoading) return <LoadingBlock rows={4} />;
  if (projects.isError) return <ErrorState message={projects.error.message} onRetry={() => void projects.refetch()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('nav.analyzer')}</h1>
          <p className="text-sm text-muted-foreground">
            Static analysis read from the project's own files. Verified findings are separate from anything a model inferred.
          </p>
        </div>
        <select
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={projectId}
          onChange={(event) => setSelected(event.target.value)}
          aria-label="Project"
        >
          {(projects.data?.items ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </div>

      {projectId ? (
        <AnalysisPanel
          projectId={projectId}
          localFolder={project.data?.sources.find((source) => source.kind === 'LOCAL_DIRECTORY')?.locator ?? null}
        />
      ) : (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              title="No projects yet"
              description="Create a project with a local folder first; the analyzer reads that folder and never runs its scripts."
              icon={<Boxes className="h-5 w-5" />}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
