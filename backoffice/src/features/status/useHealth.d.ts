export type Health = {
    status: string;
    name?: string;
    version: string;
    db: 'ok' | 'down';
};
export declare function useHealth(): import("@tanstack/react-query").UseQueryResult<Health, Error>;
