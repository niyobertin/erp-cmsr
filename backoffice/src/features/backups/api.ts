import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuditOverviewDto, AuditTableDto, AuditTableRowsDto, BackupRunDto, BackupStatusDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export const useBackupStatus = () => useQuery({ queryKey: ['backups'], queryFn: () => api.get<BackupStatusDto>('/api/v1/backups'), refetchInterval: 60_000 });

function useRun(path: string) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: () => api.post<BackupRunDto>(path, {}), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['backups'] }) });
}
export const useRunBackup = () => useRun('/api/v1/backups/run');
export const useRunRestoreTest = () => useRun('/api/v1/backups/restore-test');

/* ---------- Auditor views (CMSR-82) ---------- */
export const useAuditOverview = () => useQuery({ queryKey: ['audit', 'overview'], queryFn: () => api.get<AuditOverviewDto>('/api/v1/audit/overview') });
export const useAuditTables = () => useQuery({ queryKey: ['audit', 'tables'], queryFn: async () => (await api.get<{ data: AuditTableDto[] }>('/api/v1/audit/tables')).data });
export const useAuditTableRows = (name: string | null, page: number) =>
  useQuery({
    queryKey: ['audit', 'table', name, page],
    queryFn: () => api.get<AuditTableRowsDto>(`/api/v1/audit/tables/${name}?page=${page}&pageSize=50`),
    enabled: name !== null,
  });
