import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SettingKey, SettingsDto, TaxRateDto, VersionDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: async () => (await api.get<{ data: SettingsDto }>('/api/v1/settings')).data,
  });
}

export function useUpdateSetting() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { key: SettingKey; value: unknown; reason: string }) =>
      api.put<{ key: SettingKey; value: unknown }>(`/api/v1/settings/${input.key}`, {
        value: input.value,
        reason: input.reason,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await queryClient.invalidateQueries({ queryKey: ['version'] });
    },
  });
}

export function useTaxRates() {
  return useQuery({
    queryKey: ['tax-rates'],
    queryFn: async () => (await api.get<{ data: TaxRateDto[] }>('/api/v1/tax-rates')).data,
  });
}

export function useVersion() {
  return useQuery({
    queryKey: ['version'],
    queryFn: () => api.get<VersionDto>('/api/v1/version'),
    staleTime: 5 * 60_000,
  });
}
