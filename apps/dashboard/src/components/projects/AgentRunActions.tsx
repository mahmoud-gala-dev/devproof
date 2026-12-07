import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Field, Input, Select } from '../ui/input';
import { LoadingBlock } from '../ui/states';

interface AgentFolder {
  id: string;
  path: string;
  label: string | null;
  isPrimary: boolean;
}

interface Agent {
  id: string;
  name: string;
  status: string;
  isOnline: boolean;
  folders: AgentFolder[];
}

interface QueuedAction {
  job: { id: string; type: string; status: string };
  agent: { id: string; name: string };
}

type TestKind = 'E2E' | 'RESPONSIVE' | 'UNIT' | 'INTEGRATION';

const BROWSER_KINDS: TestKind[] = ['E2E', 'RESPONSIVE'];

/**
 * The dashboard side of the paired agent. Both actions queue a job with the same
 * payload the local agent's handlers read; when no agent is online the server
 * refuses with a 409 and this panel says so before a person clicks.
 */
function useOnlineAgents() {
  const query = useQuery<{ items: Agent[] }>({
    queryKey: ['agents'],
    queryFn: () => api.get<{ items: Agent[] }>('/agents'),
    refetchInterval: 15_000,
  });
  const online = (query.data?.items ?? []).filter((agent) => agent.isOnline);
  return { query, online };
}

function AgentGate({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useI18n();
  const { query, online } = useOnlineAgents();
  if (query.isLoading) return <LoadingBlock rows={2} />;
  if (online.length === 0) {
    return (
      <Card className="border-warning/40">
        <CardContent className="space-y-2 p-4">
          <div className="flex items-center gap-2">
            <Badge tone="warning">{t('actions.noAgentBadge')}</Badge>
            <p className="text-sm font-medium">{t('actions.noAgent')}</p>
          </div>
          <p className="text-xs text-muted-foreground">{t('actions.noAgentHint')}</p>
          <Link to="/agents" className="inline-block text-xs font-medium text-primary hover:underline">
            {t('actions.openAgents')}
          </Link>
        </CardContent>
      </Card>
    );
  }
  return <>{children}</>;
}

function QueuedNote({ queued }: { queued: QueuedAction | null }): JSX.Element | null {
  const { t } = useI18n();
  if (!queued) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {t('actions.queuedFor', { agent: queued.agent.name })}{' '}
      <Link to="/jobs" className="font-mono text-primary hover:underline">
        {queued.job.type} · {queued.job.id.slice(0, 8)}
      </Link>
    </p>
  );
}

export function StartTestRunCard({ projectId }: { projectId: string }): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { online } = useOnlineAgents();
  const [kind, setKind] = useState<TestKind>('E2E');
  const [baseUrl, setBaseUrl] = useState('');
  const [routes, setRoutes] = useState('/');
  const [folderPath, setFolderPath] = useState('');
  const [queued, setQueued] = useState<QueuedAction | null>(null);
  const isBrowser = BROWSER_KINDS.includes(kind);
  const folders = online.flatMap((agent) => agent.folders);

  const start = useMutation({
    mutationFn: () =>
      api.post<QueuedAction>(`/projects/${projectId}/test-runs`, {
        kind,
        baseUrl: isBrowser ? baseUrl.trim() : undefined,
        routes: isBrowser
          ? routes
              .split(',')
              .map((route) => route.trim())
              .filter(Boolean)
          : undefined,
        folderPath: isBrowser ? undefined : folderPath.trim(),
      }),
    onSuccess: (data) => {
      setQueued(data);
      void queryClient.invalidateQueries({ queryKey: ['tests', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('actions.testsTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <AgentGate>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('actions.kind')} htmlFor="run-kind">
              <Select id="run-kind" value={kind} onChange={(event) => setKind(event.target.value as TestKind)}>
                {(['E2E', 'RESPONSIVE', 'UNIT', 'INTEGRATION'] as TestKind[]).map((value) => (
                  <option key={value} value={value}>
                    {t(`actions.kind.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {isBrowser ? (
              <>
                <Field label={t('actions.baseUrl')} htmlFor="run-base-url" hint={t('actions.baseUrlHint')}>
                  <Input
                    id="run-base-url"
                    dir="ltr"
                    placeholder="http://localhost:3000"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                  />
                </Field>
                <Field label={t('actions.routes')} htmlFor="run-routes" hint={t('actions.routesHint')}>
                  <Input id="run-routes" dir="ltr" value={routes} onChange={(event) => setRoutes(event.target.value)} />
                </Field>
              </>
            ) : (
              <Field label={t('actions.folder')} htmlFor="run-folder" hint={t('actions.folderHint')}>
                {folders.length > 0 ? (
                  <Select id="run-folder" dir="ltr" value={folderPath} onChange={(event) => setFolderPath(event.target.value)}>
                    <option value="">{t('actions.pickFolder')}</option>
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.path}>
                        {folder.path}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input id="run-folder" dir="ltr" value={folderPath} onChange={(event) => setFolderPath(event.target.value)} />
                )}
              </Field>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => start.mutate()} disabled={start.isPending}>
              <Play className="h-3.5 w-3.5" /> {t('actions.queueTest')}
            </Button>
            {start.error ? <p className="text-xs text-destructive">{start.error.message}</p> : null}
          </div>
          <QueuedNote queued={queued} />
        </AgentGate>
      </CardContent>
    </Card>
  );
}

export function CaptureScreenshotCard({ projectId }: { projectId: string }): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [baseUrl, setBaseUrl] = useState('');
  const [width, setWidth] = useState('1440');
  const [height, setHeight] = useState('900');
  const [scenario, setScenario] = useState('');
  const [fullPage, setFullPage] = useState(true);
  const [queued, setQueued] = useState<QueuedAction | null>(null);

  const capture = useMutation({
    mutationFn: () =>
      api.post<QueuedAction>(`/projects/${projectId}/captures`, {
        baseUrl: baseUrl.trim(),
        width: Number(width) || 1440,
        height: Number(height) || 900,
        fullPage,
        scenario: scenario.trim() || undefined,
      }),
    onSuccess: (data) => {
      setQueued(data);
      void queryClient.invalidateQueries({ queryKey: ['artifacts', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('actions.captureTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <AgentGate>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('actions.baseUrl')} htmlFor="shot-base-url" hint={t('actions.baseUrlHint')}>
              <Input
                id="shot-base-url"
                dir="ltr"
                placeholder="http://localhost:3000"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
              />
            </Field>
            <Field label={t('actions.scenario')} htmlFor="shot-scenario" hint={t('actions.scenarioHint')}>
              <Input id="shot-scenario" value={scenario} onChange={(event) => setScenario(event.target.value)} />
            </Field>
            <Field label={t('actions.width')} htmlFor="shot-width">
              <Input id="shot-width" dir="ltr" inputMode="numeric" value={width} onChange={(event) => setWidth(event.target.value)} />
            </Field>
            <Field label={t('actions.height')} htmlFor="shot-height">
              <Input id="shot-height" dir="ltr" inputMode="numeric" value={height} onChange={(event) => setHeight(event.target.value)} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={fullPage} onChange={(event) => setFullPage(event.target.checked)} />
            {t('actions.fullPage')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => capture.mutate()} disabled={capture.isPending}>
              <Camera className="h-3.5 w-3.5" /> {t('actions.queueCapture')}
            </Button>
            {capture.error ? <p className="text-xs text-destructive">{capture.error.message}</p> : null}
          </div>
          <QueuedNote queued={queued} />
        </AgentGate>
      </CardContent>
    </Card>
  );
}
