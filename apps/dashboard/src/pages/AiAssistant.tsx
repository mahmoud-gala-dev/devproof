import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ProviderRow {
  provider: 'openai' | 'gemini';
  model: string;
  baseUrl: string;
  enabled: boolean;
  hasKey: boolean;
  pricingKnown: boolean;
}

interface TestResult {
  provider: string;
  model: string;
  outcome: string;
  detail: string;
  latencyMs: number;
}

interface UsageRow {
  provider: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: string;
  pricingKnown: boolean;
}

interface GenerateResult {
  text: string;
  sections: { facts: string[]; inferences: string[]; suggestions: string[]; unknowns: string[] };
  rejectedFacts: string[];
  injectionSignals: Array<{ kind: string; excerpt: string }>;
  usage: { inputTokens: number; outputTokens: number };
  costUsd: number | null;
  labelledAs: string;
}

const OUTCOME_TONE: Record<string, 'success' | 'danger' | 'warning' | 'neutral'> = {
  WORKING: 'success',
  INVALID_KEY: 'danger',
  UNKNOWN_MODEL: 'danger',
  RATE_LIMITED: 'warning',
  TIMEOUT: 'warning',
  NETWORK_FAILURE: 'danger',
  PROVIDER_ERROR: 'danger',
  NOT_CONFIGURED: 'neutral',
};

const OPERATIONS = [
  'ANALYZE_PROJECT',
  'EXPLAIN_FAILURE',
  'GENERATE_DOCUMENTATION',
  'CLIENT_SUMMARY',
  'GENERATE_PRESENTATION',
  'SUGGEST_IMPROVEMENTS',
  'RELEASE_SUMMARY',
  'GENERATE_TEXT',
] as const;

export function AiAssistantPage(): JSX.Element {
  const queryClient = useQueryClient();
  const providers = useQuery<{ items: ProviderRow[]; encryptionConfigured: boolean; activeProvider: string | null }>({
    queryKey: ['ai-providers'],
    queryFn: () => api.get('/ai/providers'),
  });
  const usage = useQuery<{ items: UsageRow[] }>({ queryKey: ['ai-usage'], queryFn: () => api.get('/ai/usage') });
  const status = useQuery<{ enabled: boolean; message: string }>({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status') });

  const [provider, setProvider] = useState<'openai' | 'gemini'>('openai');
  const [model, setModel] = useState('gpt-4o-mini');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [test, setTest] = useState<TestResult | null>(null);

  const [operation, setOperation] = useState<(typeof OPERATIONS)[number]>('ANALYZE_PROJECT');
  const [data, setData] = useState('');
  const [answer, setAnswer] = useState<GenerateResult | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.put<ProviderRow>(`/ai/providers/${provider}`, {
        model,
        baseUrl: baseUrl || undefined,
        apiKey: apiKey || undefined,
        enabled: true,
      }),
    onSuccess: () => {
      setApiKey('');
      setTest(null);
      void queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
      void queryClient.invalidateQueries({ queryKey: ['ai-status'] });
    },
  });

  const runTest = useMutation({
    mutationFn: () => api.post<TestResult>(`/ai/providers/${provider}/test`, {}),
    onSuccess: setTest,
  });

  const generate = useMutation({
    mutationFn: () => api.post<GenerateResult>('/ai/generate', { operation, data }),
    onSuccess: (result) => {
      setAnswer(result);
      void queryClient.invalidateQueries({ queryKey: ['ai-usage'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">AI Assistant</h1>
        <p className="text-sm text-muted-foreground">{status.data?.message ?? 'Reading AI status...'}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Provider</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {providers.isLoading ? <LoadingBlock /> : null}
          {providers.data ? (
            <div className="flex flex-wrap gap-2">
              {providers.data.items.length === 0 ? <Badge tone="neutral">No provider configured</Badge> : null}
              {providers.data.items.map((row) => (
                <Badge key={row.provider} tone={row.hasKey ? 'success' : 'neutral'}>
                  {row.provider} · {row.model} · {row.hasKey ? 'key stored' : 'no key'}
                </Badge>
              ))}
              {!providers.data.encryptionConfigured ? <Badge tone="warning">server has no AI_ENCRYPTION_KEY</Badge> : null}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <select
              className="rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={provider}
              onChange={(event) => setProvider(event.target.value as 'openai' | 'gemini')}
            >
              <option value="openai">OpenAI-compatible</option>
              <option value="gemini">Gemini</option>
            </select>
            <input className="rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Model" value={model} onChange={(event) => setModel(event.target.value)} />
            <input className="rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Base URL (optional)" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
            <input
              className="rounded-md border border-input bg-background px-3 py-2 text-sm"
              placeholder="API key (write-only, encrypted at rest)"
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              Save provider
            </Button>
            <Button variant="outline" onClick={() => runTest.mutate()} disabled={runTest.isPending}>
              Test connection
            </Button>
          </div>

          {test ? (
            <div className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={OUTCOME_TONE[test.outcome] ?? 'neutral'}>{test.outcome}</Badge>
                <span className="text-sm text-muted-foreground">{test.detail}</span>
                <span className="text-xs text-muted-foreground">{test.latencyMs} ms</span>
              </div>
            </div>
          ) : null}
          {save.isError ? <ErrorState message={save.error instanceof Error ? save.error.message : 'Could not save the provider'} /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ask the assistant</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select
              className="rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={operation}
              onChange={(event) => setOperation(event.target.value as (typeof OPERATIONS)[number])}
            >
              {OPERATIONS.map((value) => (
                <option key={value} value={value}>{value.replace(/_/g, ' ').toLowerCase()}</option>
              ))}
            </select>
          </div>
          <textarea
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            rows={6}
            placeholder="Paste the evidence: test results, analysis output, release notes. It is sent as untrusted data."
            value={data}
            onChange={(event) => setData(event.target.value)}
          />
          <Button onClick={() => generate.mutate()} disabled={generate.isPending || data.trim().length === 0}>
            {generate.isPending ? 'Generating...' : 'Generate'}
          </Button>
          {generate.isError ? <ErrorState message={generate.error instanceof Error ? generate.error.message : 'AI is off or not configured'} /> : null}

          {answer ? (
            <div className="space-y-3">
              <Badge tone="neutral">{answer.labelledAs}</Badge>
              {(['facts', 'inferences', 'suggestions', 'unknowns'] as const).map((section) => (
                <div key={section}>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{section}</p>
                  {answer.sections[section].length === 0 ? (
                    <p className="text-sm text-muted-foreground">none</p>
                  ) : (
                    <ul className="list-disc pl-5 text-sm">
                      {answer.sections[section].map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {answer.rejectedFacts.length > 0 ? (
                <div>
                  <p className="text-xs uppercase tracking-wide text-destructive">Facts the evidence does not support (not shown as facts)</p>
                  <ul className="list-disc pl-5 text-sm text-destructive">
                    {answer.rejectedFacts.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {answer.injectionSignals.length > 0 ? (
                <p className="text-xs text-warning">
                  {answer.injectionSignals.length} instruction-like line(s) found in the data and not followed ({answer.injectionSignals[0]!.kind}).
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {answer.usage.inputTokens} input tokens · {answer.usage.outputTokens} output tokens ·{' '}
                {answer.costUsd === null ? 'cost unavailable for this model' : `$${answer.costUsd.toFixed(6)}`}
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Usage</CardTitle>
        </CardHeader>
        <CardContent>
          {usage.isLoading ? <LoadingBlock /> : null}
          {!usage.isLoading && (usage.data?.items ?? []).length === 0 ? (
            <EmptyState title="No AI usage" description="Nothing has been generated yet." />
          ) : null}
          {(usage.data?.items ?? []).length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2">Provider</th>
                  <th className="py-2">Model</th>
                  <th className="py-2">Calls</th>
                  <th className="py-2">Input</th>
                  <th className="py-2">Output</th>
                  <th className="py-2">Cost</th>
                </tr>
              </thead>
              <tbody>
                {(usage.data?.items ?? []).map((row) => (
                  <tr key={`${row.provider}-${row.model}`} className="border-t border-border">
                    <td className="py-2">{row.provider}</td>
                    <td className="py-2">{row.model}</td>
                    <td className="py-2 tabular-nums">{row.calls}</td>
                    <td className="py-2 tabular-nums">{row.inputTokens}</td>
                    <td className="py-2 tabular-nums">{row.outputTokens}</td>
                    <td className="py-2 tabular-nums">{row.pricingKnown ? `$${Number(row.costUsd).toFixed(6)}` : 'pricing unavailable'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
