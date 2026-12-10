import { cleanup, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/lib/i18n';

const get = vi.fn();
vi.mock('../src/lib/api', () => ({ api: { get: (...args: unknown[]) => get(...args) }, ApiError: class ApiError extends Error {} }));

const constructed: Array<{ events: unknown[]; props: Record<string, unknown> }> = [];
vi.mock('rrweb-player', () => ({
  default: class FakePlayer {
    constructor(config: { props: { events: unknown[] } & Record<string, unknown> }) {
      constructed.push({ events: config.props.events, props: config.props });
    }
    $destroy() {
      return undefined;
    }
  },
}));

const { ReplayPage } = await import('../src/pages/Replay');

function render(path = '/replay/artifact-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/replay/:artifactId" element={<ReplayPage />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  constructed.length = 0;
});

afterEach(cleanup);

describe('the replay page', () => {
  it('always says it is a recording, and draws the events', async () => {
    get.mockResolvedValue({ version: 1, startedAt: 0, endedAt: 120_000, events: [{ type: 4 }, { type: 2 }] });
    render();
    await waitFor(() => expect(screen.getByTestId('replay-banner')).toBeTruthy());
    expect(screen.getByTestId('replay-banner').textContent).toContain('not the live application');
    expect(screen.getByTestId('replay-badge').textContent).toContain('Recording');
    await waitFor(() => expect(constructed).toHaveLength(1));
    expect(constructed[0]!.events).toHaveLength(2);
    expect(constructed[0]!.props.autoPlay).toBe(false);
  });

  it('refuses an artifact that is not a recording instead of drawing an empty player', async () => {
    get.mockResolvedValue({ hello: true });
    render();
    await waitFor(() => expect(screen.getByTestId('replay-invalid')).toBeTruthy());
    expect(constructed).toHaveLength(0);
  });

  it('refuses a recording with no events', async () => {
    get.mockResolvedValue({ version: 1, startedAt: 0, endedAt: 0, events: [] });
    render();
    await waitFor(() => expect(screen.getByTestId('replay-invalid')).toBeTruthy());
    expect(constructed).toHaveLength(0);
  });
});
