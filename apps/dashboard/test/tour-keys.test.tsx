import { cleanup, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/lib/i18n';

const get = vi.fn();
const post = vi.fn();
const del = vi.fn();

vi.mock('../src/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));

const { TourKeysCard } = await import('../src/components/tour/TourKeysCard');

function render(node: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(
    <QueryClientProvider client={client}>
      <I18nProvider>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  del.mockReset();
});

afterEach(cleanup);

describe('the publish keys card', () => {
  it('shows an empty state and will not create a key from a bare origin', async () => {
    get.mockResolvedValue({ items: [] });
    render(<TourKeysCard projectId="project-1" />);
    await waitFor(() => expect(screen.getByTestId('keys-empty')).toBeTruthy());
    const create = screen.getByTestId('key-create') as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('key-origin'), { target: { value: 'shop.example' } });
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('key-origin'), { target: { value: 'https://shop.example' } });
    expect(create.disabled).toBe(false);
  });

  it('shows the secret once, and only the prefix afterwards', async () => {
    get.mockResolvedValueOnce({ items: [] }).mockResolvedValue({
      items: [{ id: 'k1', prefix: 'pk_live_abcd', origins: ['https://shop.example'], mode: 'LIVE', revokedAt: null, lastUsedAt: null, createdAt: new Date().toISOString() }],
    });
    post.mockResolvedValue({ key: { id: 'k1', secret: 'pk_live_abcdefgh', prefix: 'pk_live_abcd', origins: ['https://shop.example'], mode: 'LIVE' }, note: 'once' });
    render(<TourKeysCard projectId="project-1" />);
    await waitFor(() => expect(screen.getByTestId('keys-empty')).toBeTruthy());

    fireEvent.change(screen.getByTestId('key-origin'), { target: { value: 'https://shop.example' } });
    fireEvent.click(screen.getByTestId('key-create'));

    await waitFor(() => expect(screen.getByTestId('key-secret-value').textContent).toBe('pk_live_abcdefgh'));
    expect(post).toHaveBeenCalledWith('/projects/project-1/tour-keys', { origins: ['https://shop.example'], mode: 'LIVE' });
    // The list never carries the secret, only the prefix.
    await waitFor(() => expect(screen.getByTestId('key-row-k1').textContent).toContain('pk_live_abcd…'));
    expect(screen.getByTestId('key-row-k1').textContent).not.toContain('pk_live_abcdefgh');
  });

  it('revokes a key from its row', async () => {
    get.mockResolvedValue({
      items: [{ id: 'k1', prefix: 'pk_live_abcd', origins: ['https://shop.example'], mode: 'LIVE', revokedAt: null, lastUsedAt: null, createdAt: new Date().toISOString() }],
    });
    del.mockResolvedValue(undefined);
    render(<TourKeysCard projectId="project-1" />);
    await waitFor(() => expect(screen.getByTestId('key-revoke-k1')).toBeTruthy());
    fireEvent.click(screen.getByTestId('key-revoke-k1'));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/projects/project-1/tour-keys/k1'));
  });
});
