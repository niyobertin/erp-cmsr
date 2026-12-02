import type { CSSProperties } from 'react';
/**
 * Monospace preview of a receipt exactly as printed (CMSR-58), for the back office and the POS. Pass
 * the output of `renderText()` from @cmsr/receipt-renderer (the API returns it as `receiptText`); the
 * text is shown unchanged so the preview equals the slip and the journal byte for byte. Lines that
 * are the roll's "[QR]" / "[RRA LOGO]" placeholders are replaced by the images when given.
 */
export declare function ReceiptPreview({ text, qrDataUrl, logoUrl, width, className, style, }: {
    text: string;
    /** PNG data URL of the QR code (toQrDataUrl), drawn in place of "[QR]". */
    qrDataUrl?: string | null;
    /** RRA logo, drawn in place of "[RRA LOGO]". */
    logoUrl?: string | null;
    width?: 40 | 48;
    className?: string;
    style?: CSSProperties;
}): import("react").JSX.Element;
