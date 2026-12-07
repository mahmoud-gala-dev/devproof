import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Meta } from '../lib/types';

export function useMeta() {
  return useQuery<Meta>({
    queryKey: ['meta'],
    queryFn: () => api.get<Meta>('/meta'),
    staleTime: 5 * 60_000,
  });
}
