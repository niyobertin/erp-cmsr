import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';

export type Health = { status: string; name?: string; version: string; build?: string; support?: string; db: 'ok' | 'down' };

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => api.get<Health>('/api/v1/health'),
    refetchInterval: 60_000,
  });
}
