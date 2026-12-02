import { Check, Copy, Lock, Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CODE_CLASSES, PRICE_LEVELS, type ItemDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Badge } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useRraCodes } from '../rra/api.js';
import { useItemClass, useItemStock } from './api.js';
import { formatAmount } from './format.js';

const t = en.items;
const SYNC_TONES = { PENDING: 'amber', SENT: 'green', FAILED: 'red' } as const;

/** "NT · Net": the RRA code with its name from the synced list (the code alone while loading). */
function useCodeLabel(cls: string, cd: string): string {
  const codes = useRraCodes(cls, true);
  const name = codes.data?.find((code) => code.cd === cd)?.name;
  return name ? `${cd} · ${name}` : cd;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">{children}</dl>
    </section>
  );
}

const yesNo = (value: boolean) => (value ? en.common.yes : en.common.no);
const money = (value: string | null) => (value === null ? null : formatAmount(value));

/** Read-only view of one item (CMSR-34): every RRA attribute, prices, flags and stock per branch. */
export function ItemDetailsDialog({
  open,
  item,
  canManage,
  onClose,
  onEdit,
}: {
  open: boolean;
  item: ItemDto;
  canManage: boolean;
  onClose: () => void;
  onEdit: () => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const itemClass = useItemClass(item.itemClsCd);
  const stock = useItemStock(item.id);
  const origin = useCodeLabel(CODE_CLASSES.COUNTRY, item.originCountry);
  const pkgUnit = useCodeLabel(CODE_CLASSES.PACKAGING_UNIT, item.pkgUnitCd);
  const qtyUnit = useCodeLabel(CODE_CLASSES.QUANTITY_UNIT, item.qtyUnitCd);
  const taxType = useCodeLabel(CODE_CLASSES.TAX_TYPE, item.taxTyCd);
  const isService = item.itemTyCd === 'SERVICE';

  const copyCode = async () => {
    await navigator.clipboard.writeText(item.itemCd);
    setCopied(true);
    toast.success(t.fields.copied);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Drawer open={open} onClose={onClose} title={t.details.title} className="max-w-2xl">
      <div className="space-y-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3">
          <div className="min-w-0">
            <span className="flex items-center gap-2">
              <code className="text-lg font-semibold text-slate-900">{item.itemCd}</code>
              <button
                type="button"
                onClick={() => void copyCode()}
                aria-label={t.fields.copy}
                title={t.fields.copy}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-brand-600"
              >
                {copied ? (
                  <Check className="h-4 w-4" aria-hidden />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden />
                )}
              </button>
            </span>
            <span className="mt-0.5 block truncate text-base font-medium text-slate-800">
              {item.name}
            </span>
            {item.standardName && (
              <span className="block truncate text-sm text-slate-500">{item.standardName}</span>
            )}
          </div>
          <span className="flex flex-wrap gap-1.5">
            <Badge tone={item.active ? 'green' : 'slate'}>
              {item.active ? t.statuses.active : t.statuses.inactive}
            </Badge>
            <span
              title={
                item.syncStatus === 'FAILED' && item.syncError
                  ? t.syncFailedHint(item.syncError)
                  : t.syncHint[item.syncStatus]
              }
              className="inline-flex"
            >
              <Badge tone={SYNC_TONES[item.syncStatus]}>
                {t.columns.rra}: {t.sync[item.syncStatus]}
              </Badge>
            </span>
          </span>
          {item.locked && (
            <p className="flex w-full items-start gap-2 text-xs text-amber-800">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {t.lockedNote}
            </p>
          )}
        </div>

        <Section title={t.sections.rra}>
          <div className="sm:col-span-3">
            <Detail
              label={t.fields.itemClass}
              value={itemClass.data ? `${item.itemClsCd} · ${itemClass.data.name}` : item.itemClsCd}
            />
          </div>
          <Detail label={t.fields.type} value={t.types[item.itemTyCd]} />
          <Detail label={t.fields.origin} value={origin} />
          <Detail label={t.fields.taxType} value={taxType} />
          <Detail label={t.fields.pkgUnit} value={pkgUnit} />
          <Detail label={t.fields.qtyUnit} value={qtyUnit} />
        </Section>

        <Section title={t.sections.prices}>
          <Detail label={t.fields.defaultPrice} value={money(item.defaultPrice)} mono />
          {PRICE_LEVELS.map((field, index) => (
            <Detail
              key={field}
              label={t.fields.priceLevel(index + 1)}
              value={money(item[field])}
              mono
            />
          ))}
        </Section>

        <Section title={isService ? t.sections.other : t.sections.stock}>
          {!isService && (
            <>
              <Detail label={t.fields.barcode} value={item.barcode} mono />
              <Detail label={t.fields.batchNo} value={item.batchNo} mono />
              <Detail label={t.fields.safetyQty} value={item.safetyQty} mono />
              <Detail label={t.fields.trackExpiry} value={yesNo(item.trackExpiry)} />
            </>
          )}
          <Detail label={t.fields.insurance} value={yesNo(item.insuranceApplicable)} />
          <Detail label={t.details.created} value={new Date(item.createdAt).toLocaleString()} />
          <Detail label={t.details.updated} value={new Date(item.updatedAt).toLocaleString()} />
        </Section>

        {!isService && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              {t.details.stock}
            </h3>
            {stock.isLoading && <p className="text-sm text-slate-500">{en.common.loading}</p>}
            {stock.isError && <p className="text-sm text-red-600">{stock.error.message}</p>}
            {stock.data?.length === 0 && (
              <p className="text-sm text-slate-500">{t.details.noStock}</p>
            )}
            {stock.data && stock.data.length > 0 && (
              <table className="w-full text-left text-sm">
                <tbody>
                  {stock.data.map((row) => (
                    <tr key={row.branchId} className="border-b border-slate-100 last:border-0">
                      <td className="py-2">
                        {row.bhfId} · {row.branchName}
                      </td>
                      <td className="py-2 text-right font-mono">{row.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
          <Button variant="secondary" onClick={onClose}>
            {en.common.dismiss}
          </Button>
          {canManage && (
            <Button icon={<Pencil className="h-4 w-4" />} onClick={onEdit}>
              {t.actions.edit}
            </Button>
          )}
        </div>
      </div>
    </Drawer>
  );
}
