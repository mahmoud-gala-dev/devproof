import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, FolderPlus, MonitorSmartphone, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { relativeTime } from '../lib/utils';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog, DialogContent } from '../components/ui/dialog';
import { Field, Input } from '../components/ui/input';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface AgentFolder {
  id: string;
  path: string;
  label: string | null;
  isPrimary: boolean;
}

interface Agent {
  id: string;
  name: string;
  status: 'PENDING' | 'ONLINE' | 'OFFLINE' | 'REVOKED';
  platform: string;
  version: string | null;
  lastSeenAt: string | null;
  pairedAt: string | null;
  createdAt: string;
  folders: AgentFolder[];
  isOnline: boolean;
}

interface PairingCode {
  code: string;
  expiresAt: string;
  command: string;
}

const statusTone = (status: Agent['status']): 'success' | 'warning' | 'neutral' | 'danger' =>
  status === 'ONLINE' ? 'success' : status === 'REVOKED' ? 'danger' : status === 'PENDING' ? 'warning' : 'neutral';

export function AgentsPage(): JSX.Element {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const [pairOpen, setPairOpen] = useState(false);
  const [code, setCode] = useState<PairingCode | null>(null);
  const [folderTarget, setFolderTarget] = useState<Agent | null>(null);
  const [folderPath, setFolderPath] = useState('');

  const agents = useQuery<{ items: Agent[] }>({
    queryKey: ['agents'],
    queryFn: () => api.get<{ items: Agent[] }>('/agents'),
    refetchInterval: 15_000,
  });

  const createCode = useMutation({
    mutationFn: () => api.post<PairingCode>('/agents/pairing-codes', { label: 'workstation' }),
    onSuccess: (result) => setCode(result),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.post<void>(`/agents/${id}/revoke`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['agents'] }),
  });

  const addFolder = useMutation({
    mutationFn: (input: { agentId: string; path: string }) => api.post<AgentFolder>(`/agents/${input.agentId}/folders`, { path: input.path }),
    onSuccess: () => {
      setFolderTarget(null);
      setFolderPath('');
      void queryClient.invalidateQueries({ queryKey: ['agents'] });
    },
  });

  const removeFolder = useMutation({
    mutationFn: (input: { agentId: string; folderId: string }) => api.delete<void>(`/agents/${input.agentId}/folders/${input.folderId}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['agents'] }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('nav.agents')}</h1>
          <p className="text-xs text-muted-foreground">
            Machines you paired. An agent only sees folders you authorize here, and only runs the operations this version supports.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void agents.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button
            onClick={() => {
              setCode(null);
              setPairOpen(true);
              createCode.mutate();
            }}
          >
            <Plus className="h-4 w-4" /> Pair agent
          </Button>
        </div>
      </div>

      {agents.isLoading ? (
        <LoadingBlock rows={3} />
      ) : agents.error ? (
        <ErrorState message={agents.error.message} onRetry={() => void agents.refetch()} />
      ) : (agents.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          title="No agents paired yet"
          description="Run the agent on the machine that holds your projects, pair it with a short-lived code, then authorize the folders it may read."
          icon={<MonitorSmartphone className="h-5 w-5" />}
          action={<Button onClick={() => { setCode(null); setPairOpen(true); createCode.mutate(); }}>Pair agent</Button>}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {agents.data!.items.map((agent) => (
            <Card key={agent.id}>
              <CardHeader className="flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {agent.name}
                    <Badge tone={statusTone(agent.status)}>{agent.status}</Badge>
                  </CardTitle>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {agent.platform} · v{agent.version ?? '—'} ·{' '}
                    {agent.lastSeenAt ? `seen ${relativeTime(agent.lastSeenAt, locale)}` : 'never connected'}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" aria-label="Authorize folder" onClick={() => setFolderTarget(agent)}>
                    <FolderPlus className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Revoke agent"
                    disabled={agent.status === 'REVOKED'}
                    onClick={() => {
                      if (window.confirm(`Revoke ${agent.name}? The agent will stop authenticating immediately.`)) revoke.mutate(agent.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Authorized folders</p>
                {agent.folders.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">None yet. An agent with no authorized folder refuses every path.</p>
                ) : (
                  agent.folders.map((folder) => (
                    <div key={folder.id} className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2 py-1.5">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px]" dir="ltr">
                          {folder.path}
                        </p>
                        {folder.label ? <p className="text-[10px] text-muted-foreground">{folder.label}</p> : null}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Remove folder"
                        onClick={() => removeFolder.mutate({ agentId: agent.id, folderId: folder.id })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
                <p className="pt-1 font-mono text-[10px] text-muted-foreground" dir="ltr">
                  <Cpu className="me-1 inline h-3 w-3" />
                  {agent.id}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={pairOpen} onOpenChange={setPairOpen}>
        <DialogContent title="Pair a local agent" description="The code is single use and expires in 15 minutes.">
          <div className="space-y-3">
            {createCode.isPending ? <p className="text-xs text-muted-foreground">Creating a pairing code...</p> : null}
            {createCode.error ? <p className="text-xs text-destructive">{createCode.error.message}</p> : null}
            {code ? (
              <>
                <div className="rounded-md border border-border bg-muted/40 p-3 text-center">
                  <p className="font-mono text-2xl tracking-[0.3em]" dir="ltr">
                    {code.code}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">expires {new Date(code.expiresAt).toLocaleTimeString()}</p>
                </div>
                <div>
                  <p className="mb-1 text-[11px] font-medium text-muted-foreground">Run this on the machine:</p>
                  <pre className="overflow-x-auto rounded-md border border-border bg-background p-2 text-[11px]" dir="ltr">
                    <code>{code.command}</code>
                  </pre>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Then start it with <code className="font-mono">devproof-agent start</code>. Authorize folders here before it can read anything.
                </p>
              </>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPairOpen(false)}>
                {t('common.close')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(folderTarget)} onOpenChange={(open) => (open ? null : setFolderTarget(null))}>
        <DialogContent title="Authorize a folder" description="Absolute path on the agent machine. The agent refuses anything outside it.">
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (folderTarget && folderPath.trim()) addFolder.mutate({ agentId: folderTarget.id, path: folderPath.trim() });
            }}
          >
            <Field label="Folder path" htmlFor="folder-path" hint="Example: /home/you/projects/app or C:\projects\app">
              <Input id="folder-path" dir="ltr" value={folderPath} onChange={(event) => setFolderPath(event.target.value)} placeholder="/home/you/projects/app" />
            </Field>
            {addFolder.error ? <p className="text-xs text-destructive">{addFolder.error.message}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setFolderTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={addFolder.isPending}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
