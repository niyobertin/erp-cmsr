import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Barcode,
  ChevronDown,
  CreditCard,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tag,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ApiClientError,
  Decimal,
  PERMISSIONS,
  POS_PERMISSIONS,
  PRICE_GROUPS,
  saleClientErrorField,
  type CreatedProformaDto,
  type CreatedSaleDto,
  type PosBootstrapDto,
  type PosItemDto,
  type PriceGroup,
  type StockCheckDto,
} from '@cmsr/shared';
import { Can, ClientSection, clientSectionToSale, useVsdcStatus } from '@cmsr/shared/react';
import { Logo } from '../../components/shell/Logo.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { api, session } from '../../lib/api.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { ApiErrorAlert } from './ApiErrorAlert.js';
import { CreditOverrideDialog } from '../sales/CreditOverrideDialog.js';
import { creditLimitDetails } from '../sales/creditOverride.js';
import { priceCart, useCart, useProformaCart, useTrainingCart } from './cart.js';
import { ProformaDialog, ProformaIssued } from './ProformaParts.js';
import { FefoHint } from './FefoHint.js';
import { OfflineBanner } from '../../components/shell/OfflineBanner.js';
import { FitText } from './FitText.js';
import { formatAmount, formatQty } from './format.js';
import { holdCart, listHeldCarts, recallCart, type HeldCart } from './heldCarts.js';
import { PaymentScreen, type PaymentRow } from './PaymentScreen.js';
import { CustomerPicker, type CustomerPickerHandle } from './CustomerPicker.js';
import { ReceiptScreen } from './ReceiptScreen.js';
import { useBarcodeWedge } from './useBarcodeWedge.js';

/** The catalogue is refreshed every 15 minutes (ETag: unchanged → 304, nothing downloaded). */
const BOOTSTRAP_REFRESH_MS = 15 * 60 * 1000;
const NO_DEVICE_REASON = 'Payment is disabled: this branch has no initialized VSDC device.';
const OFFLINE_LIMIT_REASON = 'Payment is disabled: no connection to RRA for 24 hours (24-hour rule). Connect the VSDC computer to the internet.';
const BLOCKED_REASON = 'Payment is disabled: the VSDC is not answering, so no receipt can be issued (RRA).';
const trainingText = en.sales.training;
const proformaText = en.sales.proformaPos;

const rwf = (value: Decimal.Value | { toString(): string }) => `RWF ${formatAmount(value)}`;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('');

/**
 * Sales › POS (CMSR-49, RRA #19): the till. Barcode scan (keyboard wedge), search, quantities with up to
 * 3 decimals, discount %, price group, customer, payment screen; amounts show any length (≥ 13 digits).
 * Shortcuts: F2 search, F4 customer, F8 pay, Esc cancel / close. Selling always needs the API: the VSDC
 * signs before anything prints.
 */
/**
 * The till. Three modes: a normal sale, Training (TS, CMSR-54) and Proforma (PS): the same screen and the same VSDC
 * signing, but a proforma collects no payment, moves no stock and asks for a valid-until date instead.
 */
export function PosPage({ trainingMode = false, proformaMode = false }: { trainingMode?: boolean; proformaMode?: boolean }) {
  const { user, activeBranchId, setActiveBranchId } = useAuth();
  const navigate = useNavigate();
  const bootstrap = useQuery({
    queryKey: ['pos', 'bootstrap', activeBranchId],
    queryFn: () => api.get<PosBootstrapDto>('/api/v1/pos/bootstrap'),
    refetchInterval: BOOTSTRAP_REFRESH_MS,
    staleTime: BOOTSTRAP_REFRESH_MS,
  });
  const vsdc = useVsdcStatus({ api, getAccessToken: session.getAccessToken, enabled: Boolean(user), branchId: activeBranchId });
  const normalCart = useCart();
  const trainingCart = useTrainingCart();
  const proformaCart = useProformaCart();
  const cart = proformaMode ? proformaCart : trainingMode ? trainingCart : normalCart;
  // Training and proforma never touch stock: no stock limit on the cart and no stock check.
  const offStock = trainingMode || proformaMode;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('');
  const [showClient, setShowClient] = useState(false);
  const [modal, setModal] = useState<'payment' | 'held' | 'proforma' | null>(null);
  const [proformaDone, setProformaDone] = useState<CreatedProformaDto | null>(null);
  const [held, setHeld] = useState<HeldCart[]>([]);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [payError, setPayError] = useState<unknown>(null);
  // CMSR-40: a credit sale over the customer's limit asks a manager, then is paid again with their token.
  const [overrideFor, setOverrideFor] = useState<{ details: NonNullable<ReturnType<typeof creditLimitDetails>>; rows: PaymentRow[] } | null>(null);
  const [paying, setPaying] = useState(false);
  const [sale, setSale] = useState<CreatedSaleDto | null>(null);
  const [salePayments, setSalePayments] = useState<PaymentRow[]>([]);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<CustomerPickerHandle>(null);
  const [fullScreen, setFullScreen] = useFullScreen();
  const data = bootstrap.data;

  const rates = useMemo(() => Object.fromEntries((data?.taxRates ?? []).map((rate) => [rate.code, rate.rate])), [data]);
  const priced = useMemo(() => (data ? priceCart(cart.lines, cart.priceGroup, rates) : null), [data, cart.lines, cart.priceGroup, rates]);
  const total = priced ? new Decimal(priced.totals.totAmt.toString()) : new Decimal(0);
  const byBarcode = useMemo(() => new Map((data?.items ?? []).filter((item) => item.barcode).map((item) => [item.barcode!, item])), [data]);

  const show = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
    setTimeout(() => setToast(null), 2500);
  }, []);

  // Never more goods in the cart than in stock (services have no stock); never a line of 0.
  const inCart = useCallback((itemId: string) => new Decimal(cart.lines.find((line) => line.item.id === itemId)?.qty || '0'), [cart.lines]);
  const addItem = useCallback(
    (item: PosItemDto, wanted: Decimal.Value = 1): boolean => {
      if (offStock || item.availableQty === null) {
        cart.add(item, new Decimal(wanted).toString());
        return true;
      }
      const left = new Decimal(item.availableQty).minus(inCart(item.id));
      if (left.lessThanOrEqualTo(0)) {
        show(new Decimal(item.availableQty).lessThanOrEqualTo(0) ? `${item.name} is out of stock` : `Only ${formatQty(item.availableQty)} ${item.name} in stock`, true);
        return false;
      }
      cart.add(item, Decimal.min(wanted, left).toString());
      return true;
    },
    [cart, inCart, show, offStock],
  );
  const setQty = (item: PosItemDto, qty: string) => {
    if (!offStock && item.availableQty !== null && qty !== '' && new Decimal(qty || '0').greaterThan(item.availableQty)) {
      show(`Only ${formatQty(item.availableQty)} ${item.name} in stock`, true);
      cart.setQty(item.id, formatQty(item.availableQty));
      return;
    }
    cart.setQty(item.id, qty);
  };

  // Barcode: from the catalogue in memory; unknown codes are checked with the API before saying so.
  const scan = useCallback(
    async (code: string) => {
      const item = byBarcode.get(code);
      if (item) {
        addItem(item);
        setQuery('');
        return;
      }
      try {
        // A barcode added after the catalogue was loaded (refreshed every 15 min): ask the API.
        const found = await api.get<{ item: PosItemDto; availableQty: string | null }>(`/api/v1/items/lookup?barcode=${encodeURIComponent(code)}`);
        addItem({ ...found.item, availableQty: found.availableQty });
        setQuery('');
      } catch (error) {
        show(error instanceof ApiClientError && error.code === 'ITEM_INACTIVE' ? error.message : `Unknown barcode ${code}`, true);
      }
    },
    [addItem, byBarcode, show],
  );
  useBarcodeWedge((code) => void scan(code), !modal && !sale);

  // Stock pre-check (CMSR-45): lines asking more than the stock turn red; the sale checks again.
  const stockLines = useDebouncedValue(
    cart.lines.filter((line) => Number(line.qty) > 0).map((line) => `${line.item.id}:${line.qty}`).join(','),
    400,
  );
  const stock = useQuery({
    queryKey: ['pos', 'stock', activeBranchId, stockLines],
    queryFn: () => api.get<StockCheckDto>(`/api/v1/sales/stock-check?lines=${stockLines}`),
    enabled: !offStock && stockLines.length > 0,
    retry: false,
  });
  const short = new Map(
    (offStock ? [] : stock.data?.lines ?? [])
      .filter((line) => !line.sufficient)
      .map((line) => [line.itemId, line]),
  );

  const blockedReason = vsdc.noDevice ? NO_DEVICE_REASON : vsdc.health?.salesBlockedReason ? OFFLINE_LIMIT_REASON : vsdc.health?.status === 'BLOCKED' ? BLOCKED_REASON : null;
  const canPay = cart.lines.length > 0 && Boolean(priced?.lines.every((line) => line.valid)) && !blockedReason;
  const maxDiscount = data?.canOverridePrice ? 100 : (data?.settings.maxLineDiscountPct ?? 0);

  const openPayment = useCallback(() => {
    if (!canPay) return;
    setPayError(null);
    setModal(proformaMode ? 'proforma' : 'payment');
  }, [canPay, proformaMode]);

  // F2 search · F4 customer · F8 pay · Esc closes the open screen, else cancels the sale.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (sale) return;
      if (event.key === 'F2') {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === 'F4') {
        event.preventDefault();
        pickerRef.current?.open();
      } else if (event.key === 'F8') {
        event.preventDefault();
        openPayment();
      } else if (event.key === 'Escape') {
        if (modal) setModal(null);
        else if (
          cart.lines.length > 0 &&
          window.confirm(
            proformaMode ? 'Cancel this quotation and empty the cart?' : trainingMode ? 'Cancel this training sale and empty the cart?' : 'Cancel this sale and empty the cart?',
          )
        )
          cart.clear();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart, modal, openPayment, sale, trainingMode]);

  const pay = async (rows: PaymentRow[], overrideToken?: string) => {
    setPaying(true);
    setPayError(null);
    setClientErrors({});
    try {
      const created = await api.postWithHeaders<CreatedSaleDto>(
        trainingMode ? '/api/v1/training/sales/invoices' : '/api/v1/sales/invoices',
        {
          ...clientSectionToSale(cart.client),
          lines: cart.lines.map((line) => ({ itemId: line.item.id, qty: line.qty, discountRate: line.discountRate || undefined })),
          payments: rows.filter((row) => Number(row.amount) > 0).map((row) => ({ methodCd: row.methodCd, amount: row.amount, reference: row.reference || undefined })),
          ...(overrideToken ? { overrideToken } : {}),
        },
        { 'Idempotency-Key': cart.key },
      );
      setModal(null);
      setSalePayments(rows);
      setSale(created);
    } catch (error) {
      // The cart stays as it is: fix and pay again (same key; a sale that was signed is never signed twice).
      setPayError(error);
      const limit = creditLimitDetails(error);
      if (limit) setOverrideFor({ details: limit, rows });
      if (error instanceof ApiClientError) {
        const field = saleClientErrorField(error);
        if (field) {
          setClientErrors({ [field]: error.message });
          setShowClient(true);
        }
      }
    } finally {
      setPaying(false);
    }
  };

  /** Proforma mode: the cart is signed as a proforma (PS) with its valid-until date; nothing is paid. */
  const issueProforma = async (validUntil: string) => {
    setPaying(true);
    setPayError(null);
    setClientErrors({});
    try {
      const created = await api.postWithHeaders<CreatedProformaDto>(
        '/api/v1/proformas',
        {
          ...clientSectionToSale(cart.client),
          lines: cart.lines.map((line) => ({ itemId: line.item.id, qty: line.qty, discountRate: line.discountRate || undefined })),
          validUntil,
        },
        { 'Idempotency-Key': cart.key },
      );
      setModal(null);
      setProformaDone(created);
    } catch (error) {
      setPayError(error);
      if (error instanceof ApiClientError) {
        const field = saleClientErrorField(error);
        if (field) {
          setClientErrors({ [field]: error.message });
          setShowClient(true);
        }
      }
    } finally {
      setPaying(false);
    }
  };

  const newSale = useCallback(() => {
    setSale(null);
    setProformaDone(null);
    cart.clear();
    setShowClient(false);
    void bootstrap.refetch();
    setTimeout(() => searchRef.current?.focus(), 0);
  }, [bootstrap, cart]);

  const hold = async () => {
    if (cart.lines.length === 0) return;
    await holdCart({ lines: cart.lines, client: cart.client, priceGroup: cart.priceGroup });
    cart.clear();
    show('Sale on hold');
  };
  const openHeld = async () => {
    setHeld(await listHeldCarts());
    setModal('held');
  };
  const recall = async (id: string) => {
    if (cart.lines.length > 0) await holdCart({ lines: cart.lines, client: cart.client, priceGroup: cart.priceGroup });
    const cartBack = await recallCart(id);
    if (cartBack) cart.load(cartBack);
    setModal(null);
  };
  const exitProforma = () => {
    if (!window.confirm(proformaText.exitConfirm)) return;
    proformaCart.clear();
    navigate('/sales/pos');
  };
  const exitTraining = () => {
    if (!window.confirm(trainingText.exitConfirm)) return;
    trainingCart.clear();
    navigate('/sales/pos');
  };

  const categories = data?.categories.filter((row) => !row.parentId) ?? [];
  const text = query.trim().toLowerCase();
  const products = (data?.items ?? []).filter(
    (item) =>
      (!category || item.categoryId === category || data?.categories.find((row) => row.id === item.categoryId)?.parentId === category) &&
      (!text || item.name.toLowerCase().includes(text) || item.itemCd.toLowerCase().includes(text) || item.barcode?.includes(text)),
  );
  const totalText = rwf(total);
  const cashierName = data?.cashier.fullName ?? user?.fullName ?? user?.username;
  const vsdcStatus = vsdc.noDevice ? 'NO_DEVICE' : (vsdc.health?.status ?? null);
  const customer = cart.client.customer;

  // Full screen: the till covers the whole window (sidebar and top bar hidden), like a POS terminal.
  return (
    <Can
      permission={trainingMode && !proformaMode ? [PERMISSIONS.SALES_TRAINING] : POS_PERMISSIONS}
      fallback={<div className="p-10 text-center text-slate-600">You do not have permission to sell.</div>}
    >
      <div
        className={clsx(
          'grid overflow-hidden bg-canvas text-slate-900',
          offStock ? 'grid-rows-[auto_auto_1fr]' : 'grid-rows-[auto_1fr]',
          fullScreen ? 'fixed inset-0 z-[45]' : 'h-full',
        )}
        data-fullscreen={fullScreen}
      >
        {fullScreen ? (
          <header className="flex items-center gap-4 bg-gradient-to-r from-navy-900 to-navy-800 px-5 py-3 text-white">
            <Logo tone="light" />
            <span className="hidden h-6 w-px bg-white/25 sm:block" aria-hidden />
            <span className="hidden text-lg font-medium text-white/85 sm:block">{proformaMode ? proformaText.title : trainingMode ? trainingText.title : 'Point of sale'}</span>
            <div className="ml-auto flex items-center gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-white/70" aria-hidden />
                <span className="sr-only">Branch</span>
                <select
                  className="rounded-lg border border-white/15 bg-navy-900/60 py-1.5 pl-2 pr-7 text-sm text-white"
                  value={activeBranchId ?? ''}
                  onChange={(event) => {
                    setActiveBranchId(event.target.value);
                    cart.clear();
                  }}
                >
                  {(user?.branches ?? []).map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name ?? branch.id} {branch.bhfId ? `· ${branch.bhfId}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <span className="hidden h-6 w-px bg-white/20 md:block" aria-hidden />
              <span className="hidden items-center gap-1.5 md:flex">
                <UserRound className="h-4 w-4 text-white/70" aria-hidden /> Cashier: {cashierName}
              </span>
              <VsdcPill status={vsdcStatus} />
              {!offStock && (
                <button type="button" onClick={() => navigate('/sales/cash')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/20 px-3 font-semibold hover:bg-white/10" title={en.cash.title}>
                  <Wallet className="h-4 w-4" aria-hidden /> {en.cash.title}
                </button>
              )}
              {offStock && (
                <button type="button" onClick={proformaMode ? exitProforma : exitTraining} className="inline-flex h-9 items-center rounded-lg border border-orange-200 px-3 font-semibold text-orange-100 hover:bg-orange-500/20">
                  {proformaMode ? proformaText.exit : trainingText.exit}
                </button>
              )}
              <button type="button" onClick={() => setFullScreen(false)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/20 px-3 font-semibold hover:bg-white/10" title="Exit full screen">
                <Minimize2 className="h-4 w-4" aria-hidden /> Exit full screen
              </button>
            </div>
          </header>
        ) : (
          <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-2.5">
            <h1 className="text-lg font-bold text-slate-900">{proformaMode ? proformaText.title : trainingMode ? trainingText.title : 'Point of sale'}</h1>
            <span className="hidden items-center gap-1.5 text-sm text-slate-600 md:flex">
              <UserRound className="h-4 w-4" aria-hidden /> Cashier: {cashierName}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {/* The app top bar shows the VSDC status from lg up. */}
              <span className="lg:hidden">
                <VsdcPill status={vsdcStatus} />
              </span>
              {!offStock && (
                <button type="button" onClick={() => navigate('/sales/cash')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700" title={en.cash.title}>
                  <Wallet className="h-4 w-4" aria-hidden /> {en.cash.title}
                </button>
              )}
              <button type="button" onClick={() => setFullScreen(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700" title="Full screen (till mode)">
                <Maximize2 className="h-4 w-4" aria-hidden /> Full screen
              </button>
              {offStock && (
                <button type="button" onClick={proformaMode ? exitProforma : exitTraining} className="inline-flex h-9 items-center rounded-lg border border-orange-300 bg-orange-50 px-3 text-sm font-semibold text-orange-900 hover:bg-orange-100">
                  {proformaMode ? proformaText.exit : trainingText.exit}
                </button>
              )}
            </div>
          </header>
        )}

        {proformaMode && (
          <div role="status" data-testid="proforma-mode-banner" className="flex w-full items-center justify-center gap-3 bg-sky-600 px-4 py-2 text-center font-extrabold tracking-wide text-white">
            <span>{proformaText.banner}</span>
            <span className="font-semibold">{proformaText.notInvoice}</span>
          </div>
        )}
        {trainingMode && !proformaMode && (
          <div
            role="status"
            data-testid="training-mode-banner"
            className="flex w-full items-center justify-center gap-3 bg-orange-500 px-4 py-2 text-center font-extrabold tracking-wide text-white"
          >
            <span>{trainingText.banner}</span>
            <span className="font-semibold">{trainingText.notOfficial}</span>
          </div>
        )}

        <main className="grid min-h-0 grid-cols-[minmax(0,3fr)_minmax(340px,2fr)]">
          {/* Products */}
          <section className="flex min-h-0 flex-col px-4 pb-4 pt-4 xl:px-5" aria-label="Products">
            <h2 className="text-xl font-semibold tracking-tight">Products</h2>
            <label className="mt-3 flex h-11 items-center gap-2.5 rounded-control border border-line-input bg-white px-3 transition-colors hover:border-line-hover focus-within:border-brand-600 focus-within:shadow-[var(--focus-ring)]">
              <Barcode className="h-[18px] w-[18px] text-slate-500" aria-hidden />
              <input
                ref={searchRef}
                data-barcode="true"
                autoFocus
                aria-label="Scan barcode or search"
                placeholder="Scan barcode or search · F2"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && query.trim()) {
                    event.preventDefault();
                    const exact = byBarcode.get(query.trim());
                    if (exact || /^\d{6,}$/.test(query.trim())) void scan(query.trim());
                    else if (products.length === 1) {
                      addItem(products[0]!);
                      setQuery('');
                    }
                  }
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-muted"
              />
              <Search className="h-4 w-4 text-slate-400" aria-hidden />
            </label>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Categories">
              {[{ id: '', name: 'All' }, ...categories].map((row) => (
                <button
                  key={row.id || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={category === row.id}
                  onClick={() => setCategory(row.id)}
                  className={clsx(
                    'h-9 shrink-0 rounded-control border px-4 text-sm font-medium transition-colors',
                    category === row.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-input bg-white text-slate-700 hover:border-line-hover',
                  )}
                >
                  {row.name}
                </button>
              ))}
            </div>
            <div className="mt-3 grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 overflow-y-auto pb-2">
              {bootstrap.isLoading && <p className="col-span-full py-10 text-center text-slate-500">Loading the catalogue…</p>}
              {bootstrap.isError && (
                <div className="col-span-full">
                  <ApiErrorAlert error={bootstrap.error} />
                </div>
              )}
              {data && products.length === 0 && <p className="col-span-full py-10 text-center text-slate-500">No product matches.</p>}
              {products.slice(0, 200).map((item) => {
                const out = !offStock && item.availableQty !== null && new Decimal(item.availableQty).lessThanOrEqualTo(0);
                const qtyInCart = cart.lines.find((line) => line.item.id === item.id)?.qty;
                const selected = Boolean(qtyInCart);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addItem(item)}
                    disabled={out}
                    aria-pressed={selected}
                    aria-label={`${item.name}${out ? ', out of stock' : ''}${selected ? `, ${qtyInCart} in the cart` : ''}`}
                    className={clsx(
                      'relative flex flex-col overflow-hidden rounded-card border bg-white text-left transition enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55',
                      // An item already in the cart stays highlighted.
                      selected ? 'border-brand-500 ring-2 ring-brand-200' : 'border-line enabled:hover:border-line-hover',
                    )}
                    data-testid="product-tile"
                  >
                    {selected && (
                      <span className="absolute right-2 top-2 z-10 min-w-[24px] rounded-full bg-brand-600 px-1.5 py-0.5 text-center text-[11px] font-bold text-white" data-testid="tile-qty">
                        {formatQty(qtyInCart!)}
                      </span>
                    )}
                    <span className={clsx('flex h-20 items-center justify-center text-2xl font-semibold', selected ? 'bg-brand-100 text-brand-700' : 'bg-gradient-to-br from-brand-50 to-slate-100 text-brand-700/70')} aria-hidden>
                      {initials(item.name)}
                    </span>
                    <span className="flex flex-1 flex-col gap-1 p-2.5">
                      <span className="line-clamp-2 font-medium leading-tight">{item.name}</span>
                      {out ? (
                        <span className="text-[11px] font-medium text-red-600">Out of stock</span>
                      ) : (
                        item.availableQty !== null && <span className="text-[11px] text-slate-500">{formatQty(item.availableQty)} in stock</span>
                      )}
                      <span className="mt-auto font-mono text-base font-semibold text-navy-800">{rwf(priceOf(item, cart.priceGroup))}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
          {/* Current sale: 40 % of the width; the products take 60 % */}
          <section className="flex min-h-0 flex-col border-l border-slate-200 bg-white px-3 pb-3 pt-3" aria-label="Current sale">
            {/* CMSR-33: amber from 20 h without RRA contact, with the time left (the shell banner is hidden in full screen) */}
            {!blockedReason && fullScreen && <OfflineBanner health={vsdc.health} />}
            {blockedReason && (
              <div role="alert" data-status={vsdc.health?.status ?? 'NO_DEVICE'} className="mb-2 flex items-start gap-2 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {blockedReason}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">Current sale</h2>
              {!trainingMode && <div className="flex gap-1.5">
                <button type="button" onClick={() => void hold()} disabled={cart.lines.length === 0} title="Hold this sale" className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line-input px-2.5 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-40">
                  <Pause className="h-4 w-4" aria-hidden /> Hold
                </button>
                <button type="button" onClick={() => void openHeld()} title="Recall a held sale" className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line-input px-2.5 text-xs font-medium text-brand-700 hover:bg-brand-50">
                  <RotateCcw className="h-4 w-4" aria-hidden /> Recall
                </button>
              </div>}
            </div>

            <div className="mt-3 grid gap-2">
              <CustomerPicker
                ref={pickerRef}
                value={customer}
                onChange={(picked) => {
                  cart.setCustomer(picked);
                  if (picked?.tin) setShowClient(true);
                }}
              />
              <label className="relative flex h-10 items-center gap-2 rounded-control border border-line-input bg-white px-3 transition-colors hover:border-line-hover focus-within:border-brand-600 focus-within:shadow-[var(--focus-ring)]">
                <Tag className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                <span className="sr-only">Price group</span>
                <select
                  aria-label="Price group"
                  className="h-full min-w-0 flex-1 appearance-none bg-transparent pr-5 text-sm outline-none"
                  value={cart.priceGroup ?? ''}
                  onChange={(event) => cart.setPriceGroup(event.target.value ? (Number(event.target.value) as PriceGroup) : null)}
                >
                  <option value="">Retail price</option>
                  {PRICE_GROUPS.map((group) => (
                    <option key={group} value={group}>
                      Price group {group}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-slate-400" aria-hidden />
              </label>
            </div>

            <div className="mt-2 rounded-control bg-slate-50">
              <button type="button" onClick={() => setShowClient((open) => !open)} aria-expanded={showClient} className="flex h-9 w-full items-center gap-2 px-3 text-left text-sm font-medium text-slate-700">
                <ChevronDown className={clsx('h-4 w-4 transition', !showClient && '-rotate-90')} aria-hidden /> Client details
                {(cart.client.custTin || customer?.tin) && <span className="ml-auto text-[11px] font-semibold text-brand-700">Purchase code needed</span>}
                {data?.settings.requireClientMobile && !(cart.client.custMobile || customer?.mobile) && <span className="ml-auto text-[11px] font-semibold text-red-700">Mobile number needed</span>}
              </button>
              {showClient && (
                <div className="px-2 pb-2">
                  <ClientSection value={cart.client} onChange={cart.setClient} api={api} errors={clientErrors} requireMobile={data?.settings.requireClientMobile} />
                </div>
              )}
            </div>

            {/* Lines: two rows each (name · total · remove / qty · price · discount · tax) */}
            <ul className="mt-2 min-h-0 flex-1 divide-y divide-line-subtle overflow-y-auto rounded-card border border-line" aria-label="Cart lines">
              {priced?.lines.map((line) => {
                const shortage = short.get(line.item.id);
                return (
                  <li key={line.item.id} className={clsx('px-3 py-2', shortage && 'bg-red-50')} data-testid="cart-line">
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900">{line.item.name}</span>
                          <span className="shrink-0 rounded bg-slate-100 px-1 text-[10px] font-semibold text-slate-500" title={`Tax type ${line.item.taxTyCd}`}>
                            {line.item.taxTyCd}
                          </span>
                        </span>
                        {shortage && <span className="block text-[11px] font-semibold text-red-700">Only {formatQty(shortage.available)} in stock</span>}
                        {line.item.trackExpiry && <FefoHint itemId={line.item.id} />}
                      </span>
                      <span className="whitespace-nowrap font-mono text-sm font-bold text-slate-900" data-testid="line-total">
                        {formatAmount(line.total)}
                      </span>
                      <button type="button" aria-label={`Remove ${line.item.name}`} onClick={() => cart.remove(line.item.id)} className="-mr-1 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-red-500 hover:bg-red-50">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="flex items-center rounded-control border border-line-input">
                        <button type="button" aria-label={`One less ${line.item.name}`} onClick={() => cart.step(line.item.id, -1)} className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50">
                          <Minus className="h-4 w-4" />
                        </button>
                        <input
                          aria-label={`Quantity of ${line.item.name}`}
                          inputMode="decimal"
                          value={line.qty}
                          onChange={(event) => setQty(line.item, event.target.value)}
                          onBlur={() => !(Number(line.qty) > 0) && cart.remove(line.item.id)}
                          className={clsx('h-8 w-14 border-x border-line-input text-center font-mono text-sm', !line.valid && 'text-red-600')}
                        />
                        <button type="button" aria-label={`One more ${line.item.name}`} onClick={() => addItem(line.item)} className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50">
                          <Plus className="h-4 w-4" />
                        </button>
                      </span>
                      <span className="min-w-0 flex-1 whitespace-nowrap text-xs text-slate-500">
                        × <span className="font-mono">{formatAmount(line.unitPrice)}</span>
                      </span>
                      <label className="flex items-center gap-1 text-xs text-slate-500" title={maxDiscount === 0 ? 'Discounts need a manager' : `Up to ${maxDiscount} %`}>
                        <input
                          aria-label={`Discount of ${line.item.name}`}
                          inputMode="decimal"
                          placeholder="0"
                          disabled={maxDiscount === 0}
                          value={line.discountRate}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (value !== '' && Number(value) > maxDiscount) return show(`Discounts above ${maxDiscount} % need a manager`, true);
                            cart.setDiscount(line.item.id, value);
                          }}
                          className="h-8 w-11 rounded-control border border-line-input text-center font-mono text-xs disabled:border-transparent disabled:bg-transparent"
                        />
                        %
                      </label>
                    </div>
                  </li>
                );
              })}
              {cart.lines.length === 0 && <li className="px-4 py-10 text-center text-sm text-slate-500">Scan a barcode or tap a product to start the sale.</li>}
            </ul>

            {/* Total due + Pay */}
            <div className="mt-2 rounded-card bg-brand-50/60 px-4 py-3">
              <div className="flex items-baseline justify-between gap-2 text-sm text-slate-600">
                <span className="font-semibold text-slate-700">{proformaMode ? proformaText.quoteTotal : 'Total due'}</span>
                {priced && !priced.totals.totTaxAmt.isZero() && <span className="text-xs">incl. VAT {formatAmount(priced.totals.totTaxAmt)}</span>}
              </div>
              <FitText max={34} min={14} className="font-bold tracking-tight text-slate-900" testId="total-due">
                {totalText}
              </FitText>
              <button
                type="button"
                onClick={openPayment}
                disabled={!canPay}
                title={blockedReason ?? undefined}
                className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-control bg-brand-600 text-lg font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <CreditCard className="h-5 w-5" aria-hidden /> {proformaMode ? `${proformaText.issue} · F8` : 'Pay · F8'}
              </button>
            </div>
          </section>
        </main>

        {modal === 'proforma' && (
          <ProformaDialog total={formatAmount(total)} issuing={paying} error={payError} hasCustomer={Boolean(customer)} onIssue={(validUntil) => void issueProforma(validUntil)} onClose={() => setModal(null)} />
        )}
        {proformaDone && <ProformaIssued created={proformaDone} onNew={newSale} />}
        {modal === 'payment' && (
          <PaymentScreen
            total={total}
            methods={data?.paymentMethods.length ? data.paymentMethods : [{ cd: '01', name: 'CASH' }]}
            paying={paying}
            error={payError}
            blockedReason={blockedReason}
            onPay={(rows) => void pay(rows)}
            onClose={() => setModal(null)}
          />
        )}
        <CreditOverrideDialog
          details={overrideFor?.details ?? null}
          onClose={() => setOverrideFor(null)}
          onApproved={(token) => {
            const pending = overrideFor;
            setOverrideFor(null);
            if (pending) void pay(pending.rows, token);
          }}
        />
        {modal === 'held' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={() => setModal(null)}>
            <div role="dialog" aria-modal="true" aria-label="Held sales" className="grid w-full max-w-md gap-3 rounded-2xl bg-white p-6 shadow-pop" onMouseDown={(event) => event.stopPropagation()}>
              <h2 className="text-xl font-bold">Held sales</h2>
              {held.length === 0 && <p className="text-slate-500">No sale on hold.</p>}
              {held.map((row) => (
                <button key={row.id} type="button" onClick={() => void recall(row.id)} className="rounded-xl border border-slate-200 px-4 py-3 text-left hover:border-brand-300">
                  <span className="block font-semibold">{row.label}</span>
                  <span className="text-sm text-slate-500">
                    {row.lines.length} line{row.lines.length === 1 ? '' : 's'} · held {new Date(row.heldAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {sale && <ReceiptScreen sale={sale} payments={salePayments} methods={data?.paymentMethods ?? []} cashier={cashierName} onNewSale={newSale} trainingMode={trainingMode} />}
        {toast && (
          <div role="status" className={clsx('fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-xl px-5 py-3 font-semibold text-white shadow-pop', toast.bad ? 'bg-red-600' : 'bg-navy-900')}>
            {toast.text}
          </div>
        )}
      </div>
    </Can>
  );
}

export function TrainingPosPage() {
  return <PosPage trainingMode />;
}

export function ProformaPosPage() {
  return <PosPage proformaMode />;
}

/**
 * Till mode: the page covers the window and the browser goes full screen (when it allows it). Leaving the
 * browser's full screen (Esc) leaves till mode too.
 */
function useFullScreen(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement) setOn(false);
    };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const set = useCallback((next: boolean) => {
    setOn(next);
    if (next && !document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    if (!next && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);
  return [on, set];
}

function priceOf(item: PosItemDto, group: PriceGroup | null): string {
  const level = group ? item[`priceL${group}` as const] : null;
  return level && Number(level) > 0 ? level : item.defaultPrice;
}


function VsdcPill({ status }: { status: 'OK' | 'DEGRADED' | 'BLOCKED' | 'NO_DEVICE' | null }) {
  if (!status) return null;
  const ok = status === 'OK';
  const label = { OK: 'VSDC Ready', DEGRADED: 'VSDC slow', BLOCKED: 'VSDC blocked', NO_DEVICE: 'No VSDC device' }[status];
  return (
    <span
      role="status"
      data-vsdc={status}
      className={clsx(
        'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold',
        ok ? 'bg-emerald-500/90 text-white' : status === 'DEGRADED' ? 'bg-amber-400 text-amber-950' : 'bg-red-600 text-white',
      )}
    >
      {ok ? <ShieldCheck className="h-4 w-4" aria-hidden /> : <ShieldAlert className="h-4 w-4" aria-hidden />} {label}
    </span>
  );
}

