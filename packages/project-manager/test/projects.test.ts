import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations, schema, type DatabaseHandle } from '@devproof/database';
import { hashPassword } from '@devproof/security';
import { ClientService, ProjectService, VersionService, ConflictError, NotFoundError } from '@devproof/project-manager';

let handle: DatabaseHandle;
let orgId: string;
let userId: string;
let projects: ProjectService;
let clients: ClientService;
let versions: VersionService;

beforeAll(async () => {
  handle = await createDatabase({ url: 'pglite://memory', memory: true });
  await runMigrations(handle);
  const [org] = await handle.db.insert(schema.organizations).values({ name: 'Test Org', slug: 'test-org' }).returning();
  const [user] = await handle.db
    .insert(schema.users)
    .values({ email: 'owner@test.local', name: 'Owner', passwordHash: await hashPassword('test-password-1234') })
    .returning();
  orgId = org!.id;
  userId = user!.id;
  await handle.db.insert(schema.memberships).values({ organizationId: orgId, userId, role: 'OWNER' });
  projects = new ProjectService(handle.db);
  clients = new ClientService(handle.db);
  versions = new VersionService(handle.db);
});

afterAll(async () => {
  await handle.close();
});

describe('project management', () => {
  it('creates a project with sources and derives a unique key', async () => {
    const first = await projects.create(
      orgId,
      userId,
      {
        name: 'Nile Storefront',
        description: 'Storefront',
        type: 'WEB_APP',
        status: 'ACTIVE',
        technologyTags: ['react'],
        sources: [{ kind: 'LOCAL_DIRECTORY', locator: 'E:\\projects\\nile' }],
      } as never,
      {},
    );
    expect(first.key).toBe('nile-storefront');

    const second = await projects.create(
      orgId,
      userId,
      { name: 'Nile Storefront', type: 'WEB_APP', status: 'ACTIVE', technologyTags: [], sources: [] } as never,
      {},
    );
    expect(second.key).toBe('nile-storefront-2');

    const detail = await projects.get(orgId, first.id);
    expect(detail.sources).toHaveLength(1);
    expect(detail.sources[0]!.isPrimary).toBe(true);
    expect(detail.versionCount).toBe(0);
  });

  it('lists with pagination and filters', async () => {
    const page = await projects.list(orgId, { page: 1, pageSize: 10 });
    expect(page.total).toBeGreaterThanOrEqual(2);
    expect(page.items[0]).toHaveProperty('clientName');
    const filtered = await projects.list(orgId, { page: 1, pageSize: 10, q: 'nile' });
    expect(filtered.total).toBeGreaterThanOrEqual(2);
  });

  it('archives and restores through the status field', async () => {
    const created = await projects.create(
      orgId,
      userId,
      { name: 'Archive Me', type: 'API', status: 'ACTIVE', technologyTags: [], sources: [] } as never,
      {},
    );
    await projects.update(orgId, userId, created.id, { status: 'ARCHIVED' } as never, {});
    let detail = await projects.get(orgId, created.id);
    expect(detail.status).toBe('ARCHIVED');
    expect(detail.archivedAt).not.toBeNull();

    await projects.update(orgId, userId, created.id, { status: 'ACTIVE' } as never, {});
    detail = await projects.get(orgId, created.id);
    expect(detail.status).toBe('ACTIVE');
    expect(detail.archivedAt).toBeNull();
  });

  it('soft deletes and hides the project afterwards', async () => {
    const created = await projects.create(
      orgId,
      userId,
      { name: 'Delete Me', type: 'LIBRARY', status: 'ACTIVE', technologyTags: [], sources: [] } as never,
      {},
    );
    await projects.delete(orgId, userId, created.id, {});
    await expect(projects.get(orgId, created.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects a project from another organization', async () => {
    const [otherOrg] = await handle.db.insert(schema.organizations).values({ name: 'Other', slug: 'other-org' }).returning();
    const created = await projects.create(
      orgId,
      userId,
      { name: 'Scoped', type: 'API', status: 'ACTIVE', technologyTags: [], sources: [] } as never,
      {},
    );
    await expect(projects.get(otherOrg!.id, created.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('versions', () => {
  it('keeps one current version and rejects duplicate labels', async () => {
    const project = await projects.create(
      orgId,
      userId,
      { name: 'Versioned', type: 'WEB_APP', status: 'ACTIVE', technologyTags: [], sources: [] } as never,
      {},
    );
    const v1 = await versions.create(orgId, userId, project.id, { label: 'v1' } as never, {});
    const v2 = await versions.create(orgId, userId, project.id, { label: 'v2' } as never, {});
    const list = await versions.list(orgId, project.id);
    expect(list.filter((version) => version.isCurrent)).toHaveLength(1);
    expect(list.find((version) => version.isCurrent)!.id).toBe(v2.id);

    await expect(versions.create(orgId, userId, project.id, { label: 'v1' } as never, {})).rejects.toBeInstanceOf(ConflictError);

    await versions.update(orgId, userId, project.id, v1.id, { isCurrent: true });
    const after = await versions.list(orgId, project.id);
    expect(after.filter((version) => version.isCurrent)).toHaveLength(1);
    expect(after.find((version) => version.isCurrent)!.id).toBe(v1.id);
  });
});

describe('clients', () => {
  it('refuses to delete a client that still owns projects', async () => {
    const client = await clients.create(orgId, userId, { name: 'Linked Client' } as never, {});
    await projects.create(
      orgId,
      userId,
      { name: 'Linked Project', type: 'WEB_APP', status: 'ACTIVE', technologyTags: [], sources: [], clientId: client.id } as never,
      {},
    );
    await expect(clients.delete(orgId, userId, client.id, {})).rejects.toBeInstanceOf(ConflictError);
  });

  it('counts projects per client and deletes an empty client', async () => {
    const client = await clients.create(orgId, userId, { name: 'Empty Client', company: 'Empty LLC' } as never, {});
    const detail = await clients.get(orgId, client.id);
    expect(detail.projectCount).toBe(0);
    await clients.delete(orgId, userId, client.id, {});
    await expect(clients.get(orgId, client.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
