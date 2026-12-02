import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { downloadFile } from '../../lib/download.js';
const qs = (query) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.toString();
};
export const useJournal = (filter) => useQuery({ queryKey: ['journal', filter], queryFn: () => api.get(`/api/v1/audit/journal?${qs(filter)}`), placeholderData: keepPreviousData });
export const useJournalEntry = (id) => useQuery({ queryKey: ['journal', 'entry', id], queryFn: () => api.get(`/api/v1/audit/journal/${id}`), enabled: Boolean(id) });
export const useJournalDevices = () => useQuery({ queryKey: ['journal', 'devices'], queryFn: () => api.get('/api/v1/audit/journal/devices'), staleTime: 60_000 });
export const useVerifyJournal = () => useMutation({ mutationFn: (deviceId) => api.get(`/api/v1/audit/journal/verify?deviceId=${deviceId}`) });
/** Downloads the zip export (audited by the API) with the session token. */
export const downloadJournalZip = (filter) => downloadFile(`/api/v1/audit/journal/export?${qs(filter)}`, 'electronic-journal.zip');
//# sourceMappingURL=api.js.map