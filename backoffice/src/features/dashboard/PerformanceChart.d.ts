export type ChartSeries = {
    label: string;
    color: string;
    values: readonly number[];
};
/**
 * Area line chart. Values (RWF, used only for drawing) are spread evenly across the width;
 * x labels are spread evenly too.
 */
export declare function PerformanceChart({ series, xLabels, label, }: {
    series: ChartSeries[];
    xLabels: string[];
    label: string;
}): import("react").JSX.Element;
