import { CheckCircle2, Download, Printer } from 'lucide-react';
import { useState } from 'react';
import type { SalesInvoiceDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Dialog } from '../../components/ui/Popover.js';
import { en } from '../../i18n/en.js';

const t = en.sales.refundDone;

type Paper = 'A4' | 'MM80';

/** Shown after a refund is signed: the refund receipt can be printed or downloaded right away, in A4 or 80 mm. */
export function RefundDoneDialog({
  refund,
  onClose,
  onDeliver,
}: {
  refund: SalesInvoiceDto | null;
  onClose: () => void;
  onDeliver: (row: SalesInvoiceDto, how: 'download' | 'print', paper: Paper) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (how: 'download' | 'print', paper: Paper) => {
    if (!refund) return;
    setBusy(true);
    try {
      await onDeliver(refund, how, paper);
    } finally {
      setBusy(false);
    }
  };
  const options: { how: 'download' | 'print'; paper: Paper; label: string }[] = [
    { how: 'download', paper: 'A4', label: t.downloadA4 },
    { how: 'download', paper: 'MM80', label: t.download80 },
    { how: 'print', paper: 'A4', label: t.printA4 },
    { how: 'print', paper: 'MM80', label: t.print80 },
  ];
  return (
    <Dialog open={Boolean(refund)} onClose={onClose} title={t.title} className="max-w-md">
      {refund && (
        <div className="space-y-4 p-5">
          <p className="flex items-start gap-3 text-sm text-slate-700" role="status">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <span>{t.message(refund.label, refund.invcNo)}</span>
          </p>
          <p className="text-sm text-slate-600">{t.question}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((option) => (
              <Button
                key={`${option.how}-${option.paper}`}
                variant="secondary"
                disabled={busy}
                onClick={() => void run(option.how, option.paper)}
              >
                {option.how === 'download' ? <Download className="h-4 w-4" /> : <Printer className="h-4 w-4" />}
                {option.label}
              </Button>
            ))}
          </div>
          <div className="flex justify-end">
            <Button onClick={onClose}>{t.close}</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
