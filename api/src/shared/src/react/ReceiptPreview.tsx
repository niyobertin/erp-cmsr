import type { CSSProperties } from 'react';

/**
 * Monospace preview of a receipt exactly as printed (CMSR-58), for the back office and the POS. Pass
 * the output of `renderText()` from @cmsr/receipt-renderer (the API returns it as `receiptText`); the
 * text is shown unchanged so the preview equals the slip and the journal byte for byte. Lines that
 * are the roll's "[QR]" / "[RRA LOGO]" placeholders are replaced by the images when given.
 */
export function ReceiptPreview({
  text,
  qrDataUrl,
  // The back office serves the RRA logo itself, so a receipt never shows the placeholder.
  logoUrl = '/rra-ebm-logo.png',
  width = 40,
  className,
  style,
}: {
  text: string;
  /** PNG data URL of the QR code (toQrDataUrl), drawn in place of "[QR]". */
  qrDataUrl?: string | null;
  /** RRA logo, drawn in place of "[RRA LOGO]"; null keeps the placeholder text. */
  logoUrl?: string | null;
  width?: 40 | 48;
  className?: string;
  style?: CSSProperties;
}) {
  const lines = text.split('\n');
  return (
    <div
      role="document"
      aria-label="Receipt preview"
      data-testid="receipt-preview"
      className={className}
      style={{
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: 12,
        lineHeight: 1.35,
        background: '#fff',
        color: '#0f172a',
        padding: '16px 12px',
        width: `calc(${width}ch + 24px)`,
        boxSizing: 'border-box',
        ...style,
      }}
    >
      {lines.map((line, index) => {
        const trimmed = line.trim();
        if (trimmed === '[QR]' && qrDataUrl) {
          return <img key={index} src={qrDataUrl} alt="Receipt QR code" style={{ display: 'block', width: 120, height: 120, margin: '4px auto' }} />;
        }
        if (trimmed === '[RRA LOGO]' && logoUrl) {
          return <img key={index} src={logoUrl} alt="RRA logo" style={{ display: 'block', height: 40, margin: '0 auto 4px' }} />;
        }
        return (
          <pre key={index} style={{ margin: 0, font: 'inherit', whiteSpace: 'pre' }}>
            {line || ' '}
          </pre>
        );
      })}
    </div>
  );
}
