import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
export function useHealth() {
    return useQuery({
        queryKey: ['health'],
        queryFn: () => api.get('/api/v1/health'),
        refetchInterval: 60_000,
    });
}
//# sourceMappingURL=useHealth.js.map