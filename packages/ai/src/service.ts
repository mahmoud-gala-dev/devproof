import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { aiProviderConfigs, aiUsage } from '@devproof/database';
import { AiAssistant, type AssistantAnswer } from './assistant.js';
import { decryptSecret, encryptSecret, MissingEncryptionKeyError } from './crypto.js';
import { priceFor } from './pricing.js';
import { redactSecrets } from './redact.js';
import { synthesizeSpeech, type SpeechInput, type SpeechResult } from './narration.js';
import { DEFAULT_GEMINI_BASE_URL, DEFAULT_OPENAI_BASE_URL } from './providers.js';
import { AiError, type AiOperation, type AiOutcome, type AiProviderName, type FetchLike, type ProviderConfig } from './types.js';

export interface AiServiceOptions {
  /** Null when no encryption key is configured: provider keys then cannot be stored. */
  encryptionKey: string | null;
  timeoutMs: number;
  fetch?: FetchLike;
}

export interface ProviderView {
  provider: AiProviderName;
  model: string;
  baseUrl: string;
  enabled: boolean;
  hasKey: boolean;
  pricingKnown: boolean;
}

export interface TestConnectionResult {
  provider: AiProviderName;
  model: string;
  outcome: AiOutcome;
  detail: string;
  latencyMs: number;
}

export class AiService {
  constructor(
    private readonly db: Database,
    private readonly options: AiServiceOptions,
  ) {}

  private get fetchImpl(): FetchLike {
    return this.options.fetch ?? ((globalThis.fetch as unknown) as FetchLike);
  }

  /** Replace the HTTP transport. Used by tests, and by a deployment behind a gateway. */
  useTransport(fetch: FetchLike): void {
    this.options.fetch = fetch;
  }

  async list(organizationId: string): Promise<ProviderView[]> {
    const rows = await this.db.select().from(aiProviderConfigs).where(eq(aiProviderConfigs.organizationId, organizationId));
    return rows.map((row) => ({
      provider: row.provider as AiProviderName,
      model: row.model,
      baseUrl: row.baseUrl ?? (row.provider === 'gemini' ? DEFAULT_GEMINI_BASE_URL : DEFAULT_OPENAI_BASE_URL),
      enabled: row.isEnabled,
      // The key itself is never returned by any API, only whether one is stored.
      hasKey: Boolean(row.apiKeyCiphertext),
      pricingKnown: Boolean(priceFor(row.provider as AiProviderName, row.model)),
    }));
  }

  async save(
    organizationId: string,
    provider: AiProviderName,
    input: { model: string; baseUrl?: string | null; apiKey?: string | null; enabled?: boolean },
  ): Promise<ProviderView> {
    let ciphertext: string | null | undefined;
    if (input.apiKey === null) ciphertext = null;
    else if (typeof input.apiKey === 'string' && input.apiKey.length > 0) {
      ciphertext = encryptSecret(input.apiKey, this.options.encryptionKey);
    }
    const values = {
      organizationId,
      provider,
      model: input.model,
      baseUrl: input.baseUrl ?? null,
      isEnabled: input.enabled ?? true,
      ...(ciphertext === undefined ? {} : { apiKeyCiphertext: ciphertext }),
      updatedAt: new Date(),
    };
    const [row] = await this.db
      .insert(aiProviderConfigs)
      .values(values)
      .onConflictDoUpdate({ target: [aiProviderConfigs.organizationId, aiProviderConfigs.provider], set: values })
      .returning();
    return {
      provider: row!.provider as AiProviderName,
      model: row!.model,
      baseUrl: row!.baseUrl ?? (provider === 'gemini' ? DEFAULT_GEMINI_BASE_URL : DEFAULT_OPENAI_BASE_URL),
      enabled: row!.isEnabled,
      hasKey: Boolean(row!.apiKeyCiphertext),
      pricingKnown: Boolean(priceFor(provider, row!.model)),
    };
  }

  /** Internal only: decrypts the key to make a call. Never returned to a caller. */
  private async config(organizationId: string, provider: AiProviderName): Promise<ProviderConfig | null> {
    const [row] = await this.db
      .select()
      .from(aiProviderConfigs)
      .where(and(eq(aiProviderConfigs.organizationId, organizationId), eq(aiProviderConfigs.provider, provider)))
      .limit(1);
    if (!row || !row.apiKeyCiphertext || !row.isEnabled) return null;
    return {
      provider,
      model: row.model,
      baseUrl: row.baseUrl,
      apiKey: decryptSecret(row.apiKeyCiphertext, this.options.encryptionKey),
      timeoutMs: this.options.timeoutMs,
    };
  }

  async activeProvider(organizationId: string): Promise<AiProviderName | null> {
    const rows = await this.db.select().from(aiProviderConfigs).where(and(eq(aiProviderConfigs.organizationId, organizationId), eq(aiProviderConfigs.isEnabled, true)));
    const withKey = rows.find((row) => row.apiKeyCiphertext);
    return withKey ? (withKey.provider as AiProviderName) : null;
  }

  /** One tiny round trip, reported as its own outcome rather than a generic failure. */
  async testConnection(organizationId: string, provider: AiProviderName): Promise<TestConnectionResult> {
    const [row] = await this.db
      .select()
      .from(aiProviderConfigs)
      .where(and(eq(aiProviderConfigs.organizationId, organizationId), eq(aiProviderConfigs.provider, provider)))
      .limit(1);
    const model = row?.model ?? 'not set';
    if (!row) return { provider, model, outcome: 'NOT_CONFIGURED', detail: 'No provider settings are saved yet', latencyMs: 0 };
    if (!row.apiKeyCiphertext) return { provider, model, outcome: 'NOT_CONFIGURED', detail: 'No API key is stored for this provider', latencyMs: 0 };
    if (!row.isEnabled) return { provider, model, outcome: 'NOT_CONFIGURED', detail: 'This provider is switched off', latencyMs: 0 };
    let config: ProviderConfig;
    try {
      config = { provider, model: row.model, baseUrl: row.baseUrl, apiKey: decryptSecret(row.apiKeyCiphertext, this.options.encryptionKey), timeoutMs: this.options.timeoutMs };
    } catch (error) {
      return {
        provider,
        model,
        outcome: 'NOT_CONFIGURED',
        detail: error instanceof MissingEncryptionKeyError ? error.message : 'The stored key could not be read',
        latencyMs: 0,
      };
    }
    const assistant = new AiAssistant(config, { fetch: this.fetchImpl });
    const started = Date.now();
    try {
      const answer = await assistant.run('GENERATE_TEXT', {
        data: 'connection test',
        label: 'connection test',
        extraInstruction: 'Reply with the single word OK and nothing else.',
      });
      return { provider, model, outcome: 'WORKING', detail: `The provider answered in ${answer.latencyMs} ms`, latencyMs: Date.now() - started };
    } catch (error) {
      const outcome: AiOutcome = error instanceof AiError ? error.outcome : 'PROVIDER_ERROR';
      const detail = redactSecrets(error instanceof Error ? error.message : String(error), [config.apiKey]);
      return { provider, model, outcome, detail, latencyMs: Date.now() - started };
    }
  }

  async run(
    organizationId: string,
    input: { operation: AiOperation; data: string; instruction?: string; projectId?: string | null; provider?: AiProviderName; label?: string },
  ): Promise<AssistantAnswer & { usageId: string }> {
    const provider = input.provider ?? (await this.activeProvider(organizationId));
    if (!provider) throw new AiError('NOT_CONFIGURED', 'AI is switched off or not configured. Everything else keeps working.');
    const config = await this.config(organizationId, provider);
    if (!config) throw new AiError('NOT_CONFIGURED', 'AI is switched off or has no key. Everything else keeps working.');
    const assistant = new AiAssistant(config, { fetch: this.fetchImpl });
    const answer = input.instruction
      ? await assistant.generateText(input.instruction, input.data, input.label)
      : await assistant.run(input.operation, { data: input.data, label: input.label });
    const [row] = await this.db
      .insert(aiUsage)
      .values({
        organizationId,
        projectId: input.projectId ?? null,
        provider: answer.provider,
        model: answer.model,
        inputTokens: answer.usage.inputTokens,
        outputTokens: answer.usage.outputTokens,
        // Null cost is stored as zero and reported as "pricing unavailable".
        costUsd: String(answer.costUsd ?? 0),
      })
      .returning({ id: aiUsage.id });
    return { ...answer, usageId: row!.id };
  }

  /**
   * Speech, billed by characters rather than tokens, so no ai_usage row is
   * written: a zero-token row would be a lie about what was spent.
   */
  async speech(
    organizationId: string,
    input: SpeechInput,
    options: { provider?: AiProviderName; model?: string } = {},
  ): Promise<SpeechResult> {
    const provider = options.provider ?? (await this.activeProvider(organizationId));
    if (!provider) throw new AiError('NOT_CONFIGURED', 'AI is switched off or not configured. Everything else keeps working.');
    const config = await this.config(organizationId, provider);
    if (!config) throw new AiError('NOT_CONFIGURED', 'AI is switched off or has no key. Everything else keeps working.');
    return synthesizeSpeech({ ...config, model: options.model ?? config.model }, input, { fetch: this.fetchImpl });
  }

  async usage(organizationId: string) {
    const rows = await this.db
      .select({
        provider: aiUsage.provider,
        model: aiUsage.model,
        calls: sql<number>`count(*)::int`,
        inputTokens: sql<number>`coalesce(sum(${aiUsage.inputTokens}),0)::int`,
        outputTokens: sql<number>`coalesce(sum(${aiUsage.outputTokens}),0)::int`,
        costUsd: sql<string>`coalesce(sum(${aiUsage.costUsd}),0)::text`,
      })
      .from(aiUsage)
      .where(eq(aiUsage.organizationId, organizationId))
      .groupBy(aiUsage.provider, aiUsage.model);
    const recent = await this.db.select().from(aiUsage).where(eq(aiUsage.organizationId, organizationId)).orderBy(desc(aiUsage.createdAt)).limit(20);
    return {
      items: rows.map((row) => ({
        ...row,
        pricingKnown: Boolean(priceFor(row.provider as AiProviderName, row.model)),
      })),
      recent: recent.map((row) => ({
        id: row.id,
        provider: row.provider,
        model: row.model,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        costUsd: row.costUsd,
        at: row.createdAt,
      })),
    };
  }
}
