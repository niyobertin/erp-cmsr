/**
 * Sales › POS (CMSR-49, RRA #19): the till. Barcode scan (keyboard wedge), search, quantities with up to
 * 3 decimals, discount %, price group, customer, payment screen; amounts show any length (≥ 13 digits).
 * Shortcuts: F2 search, F4 customer, F8 pay, Esc cancel / close. Selling always needs the API: the VSDC
 * signs before anything prints.
 */
export declare function PosPage({ trainingMode }: {
    trainingMode?: boolean;
}): import("react").JSX.Element;
export declare function TrainingPosPage(): import("react").JSX.Element;
