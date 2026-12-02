import type { BranchDto, CompanyDto, CreateBranchInput, CreateCompanyInput, DeviceDto, UpdateBranchInput, UpdateCompanyInput } from '@cmsr/shared';
export declare const orgKeys: {
    companies: readonly ["companies"];
    company: (id: string) => readonly ["companies", string];
    branches: (companyId: string) => readonly ["companies", string, "branches"];
    devices: (branchId: string) => readonly ["branches", string, "devices"];
    device: (id: string) => readonly ["devices", string];
};
export declare function useCompanies(): import("@tanstack/react-query").UseQueryResult<CompanyDto[], Error>;
export declare function useCompany(id: string): import("@tanstack/react-query").UseQueryResult<CompanyDto, Error>;
export declare function useSaveCompany(): import("@tanstack/react-query").UseMutationResult<CompanyDto, Error, {
    id?: string;
    values: CreateCompanyInput | UpdateCompanyInput;
}, unknown>;
export declare function useBranches(companyId: string): import("@tanstack/react-query").UseQueryResult<BranchDto[], Error>;
export declare function useSaveBranch(companyId: string): import("@tanstack/react-query").UseMutationResult<BranchDto, Error, {
    id?: string;
    values: CreateBranchInput | UpdateBranchInput;
}, unknown>;
export declare function useBranchDevices(branchId: string | null): import("@tanstack/react-query").UseQueryResult<DeviceDto[], Error>;
export declare function useCreateDevice(branchId: string): import("@tanstack/react-query").UseMutationResult<DeviceDto, Error, {
    deviceSerial: string;
    vsdcBaseUrl: string;
    environment?: "TEST" | "PRODUCTION" | undefined;
}, unknown>;
export declare function useDevice(id: string): import("@tanstack/react-query").UseQueryResult<DeviceDto, Error>;
export declare function useInitializeDevice(id: string): import("@tanstack/react-query").UseMutationResult<DeviceDto, Error, void, unknown>;
