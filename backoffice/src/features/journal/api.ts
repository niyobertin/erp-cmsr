import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { JournalDeviceDto, JournalEntryDetailDto, JournalLabel, JournalListDto, JournalVerifyDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { downloadFile } from '../../lib/download.js';

export type JournalFilter = { deviceId?: string; from?: string; to?: string; label?: JournalLabel; page?: number; pageSize?: number };

const qs = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
};

export const useJournal = (filter: JournalFilter) =>
  useQuery({ queryKey: ['journal', filter], queryFn: () => api.get<JournalListDto>(`/api/v1/audit/journal?${qs(filter)}`), placeholderData: keepPreviousData });

export const useJournalEntry = (id: string | null) =>
  useQuery({ queryKey: ['journal', 'entry', id], queryFn: () => api.get<JournalEntryDetailDto>(`/api/v1/audit/journal/${id}`), enabled: Boolean(id) });

export const useJournalDevices = () =>
  useQuery({ queryKey: ['journal', 'devices'], queryFn: () => api.get<{ data: JournalDeviceDto[] }>('/api/v1/audit/journal/devices'), staleTime: 60_000 });

export const useVerifyJournal = () =>
  useMutation({ mutationFn: (deviceId: string) => api.get<JournalVerifyDto>(`/api/v1/audit/journal/verify?deviceId=${deviceId}`) });

/** Downloads the zip export (audited by the API) with the session token. */
export const downloadJournalZip = (filter: { deviceId?: string; from?: string; to?: string }): Promise<void> =>
  downloadFile(`/api/v1/audit/journal/export?${qs(filter)}`, 'electronic-journal.zip');
