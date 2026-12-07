import { createHash } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { documentVersions, documents } from '@devproof/database';
import type { DocumentCategory } from './types.js';

export const hashContent = (content: string): string => createHash('sha256').update(content, 'utf8').digest('hex');

export interface DocumentView {
  id: string;
  projectId: string;
  category: string;
  title: string;
  version: number;
  content: string;
  contentHash: string;
  editedByHuman: boolean;
  updatedAt: string;
}

export class DocumentConflictError extends Error {
  readonly code = 'DOCUMENT_EDITED_BY_HUMAN';
  constructor(message: string) {
    super(message);
    this.name = 'DocumentConflictError';
  }
}

export class DocumentationService {
  constructor(private readonly db: Database) {}

  private async latestVersion(documentId: string) {
    const [row] = await this.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.version))
      .limit(1);
    return row ?? null;
  }

  async list(organizationId: string, projectId: string): Promise<DocumentView[]> {
    const rows = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.organizationId, organizationId), eq(documents.projectId, projectId)))
      .orderBy(desc(documents.updatedAt));
    const views: DocumentView[] = [];
    for (const row of rows) {
      const version = await this.latestVersion(row.id);
      if (!version) continue;
      views.push({
        id: row.id,
        projectId: row.projectId,
        category: row.category,
        title: row.title,
        version: version.version,
        content: version.content,
        contentHash: version.contentHash,
        editedByHuman: version.editedByHuman,
        updatedAt: version.createdAt.toISOString(),
      });
    }
    return views;
  }

  async get(organizationId: string, documentId: string): Promise<DocumentView | null> {
    const [row] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    const version = await this.latestVersion(row.id);
    if (!version) return null;
    return {
      id: row.id,
      projectId: row.projectId,
      category: row.category,
      title: row.title,
      version: version.version,
      content: version.content,
      contentHash: version.contentHash,
      editedByHuman: version.editedByHuman,
      updatedAt: version.createdAt.toISOString(),
    };
  }

  /**
   * Save a generated document. A document that a human edited is never overwritten
   * without `force`, because regenerating would silently discard their work.
   */
  async saveGenerated(input: {
    organizationId: string;
    projectId: string;
    category: DocumentCategory;
    title: string;
    content: string;
    force?: boolean;
  }): Promise<{ document: DocumentView; action: 'CREATED' | 'UPDATED' | 'UNCHANGED' }> {
    const [existing] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.projectId, input.projectId), eq(documents.category, input.category)))
      .limit(1);

    if (!existing) {
      const [created] = await this.db
        .insert(documents)
        .values({ organizationId: input.organizationId, projectId: input.projectId, category: input.category, title: input.title })
        .returning();
      await this.db.insert(documentVersions).values({
        documentId: created!.id,
        version: 1,
        content: input.content,
        contentHash: hashContent(input.content),
        editedByHuman: false,
      });
      return { document: (await this.get(input.organizationId, created!.id))!, action: 'CREATED' };
    }

    const latest = await this.latestVersion(existing.id);
    if (!latest) throw new Error('document has no version');
    const nextHash = hashContent(input.content);
    if (latest.contentHash === nextHash) {
      return { document: (await this.get(input.organizationId, existing.id))!, action: 'UNCHANGED' };
    }
    if (latest.editedByHuman && !input.force) {
      throw new DocumentConflictError('This document was edited by hand. Regenerating would replace those edits; confirm to overwrite.');
    }
    await this.db.insert(documentVersions).values({
      documentId: existing.id,
      version: latest.version + 1,
      content: input.content,
      contentHash: nextHash,
      editedByHuman: false,
    });
    await this.db.update(documents).set({ title: input.title, updatedAt: new Date() }).where(eq(documents.id, existing.id));
    return { document: (await this.get(input.organizationId, existing.id))!, action: 'UPDATED' };
  }

  async saveManual(input: { organizationId: string; documentId: string; content: string }): Promise<DocumentView> {
    const current = await this.get(input.organizationId, input.documentId);
    if (!current) throw new Error('document not found');
    const nextHash = hashContent(input.content);
    if (nextHash === current.contentHash) return current;
    await this.db.insert(documentVersions).values({
      documentId: current.id,
      version: current.version + 1,
      content: input.content,
      contentHash: nextHash,
      editedByHuman: true,
    });
    await this.db.update(documents).set({ updatedAt: new Date() }).where(eq(documents.id, current.id));
    return (await this.get(input.organizationId, input.documentId))!;
  }

  async versions(organizationId: string, documentId: string) {
    const current = await this.get(organizationId, documentId);
    if (!current) return null;
    const rows = await this.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.version));
    return rows.map((row) => ({
      version: row.version,
      contentHash: row.contentHash,
      editedByHuman: row.editedByHuman,
      createdAt: row.createdAt.toISOString(),
      bytes: Buffer.byteLength(row.content, 'utf8'),
    }));
  }

  async versionContent(organizationId: string, documentId: string, version: number): Promise<string | null> {
    const current = await this.get(organizationId, documentId);
    if (!current) return null;
    const [row] = await this.db
      .select()
      .from(documentVersions)
      .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.version, version)))
      .limit(1);
    return row?.content ?? null;
  }
}
