import { jsx as _jsx } from "react/jsx-runtime";
/**
 * Monospace preview of a receipt exactly as printed (CMSR-58), for the back office and the POS. Pass
 * the output of `renderText()` from @cmsr/receipt-renderer (the API returns it as `receiptText`); the
 * text is shown unchanged so the preview equals the slip and the journal byte for byte. Lines that
 * are the roll's "[QR]" / "[RRA LOGO]" placeholders are replaced by the images when given.
 */
export function ReceiptPreview({ text, qrDataUrl, logoUrl, width = 40, className, style, }) {
    const lines = text.split('\n');
    return (_jsx("div", { role: "document", "aria-label": "Receipt preview", "data-testid": "receipt-preview", className: className, style: {
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: 12,
            lineHeight: 1.35,
            background: '#fff',
            color: '#0f172a',
            padding: '16px 12px',
            width: `calc(${width}ch + 24px)`,
            boxSizing: 'border-box',
            ...style,
        }, children: lines.map((line, index) => {
            const trimmed = line.trim();
            if (trimmed === '[QR]' && qrDataUrl) {
                return _jsx("img", { src: qrDataUrl, alt: "Receipt QR code", style: { display: 'block', width: 120, height: 120, margin: '4px auto' } }, index);
            }
            if (trimmed === '[RRA LOGO]' && logoUrl) {
                return _jsx("img", { src: logoUrl, alt: "RRA logo", style: { display: 'block', height: 40, margin: '0 auto 4px' } }, index);
            }
            return (_jsx("pre", { style: { margin: 0, font: 'inherit', whiteSpace: 'pre' }, children: line || ' ' }, index));
        }) }));
}
//# sourceMappingURL=ReceiptPreview.js.map