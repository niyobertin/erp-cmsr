import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Barcode, ChevronDown, CreditCard, MapPin, Maximize2, Minimize2, Minus, Pause, Plus, RotateCcw, Search, ShieldAlert, ShieldCheck, Tag, UserRound, X, } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError, Decimal, PERMISSIONS, POS_PERMISSIONS, PRICE_GROUPS, saleClientErrorField, } from '@cmsr/shared';
import { Can, ClientSection, clientSectionToSale, useVsdcStatus } from '@cmsr/shared/react';
import { Logo } from '../../components/shell/Logo.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { api, session } from '../../lib/api.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { ApiErrorAlert } from './ApiErrorAlert.js';
import { priceCart, useCart, useTrainingCart } from './cart.js';
import { FitText } from './FitText.js';
import { formatAmount, formatQty } from './format.js';
import { holdCart, listHeldCarts, recallCart } from './heldCarts.js';
import { PaymentScreen } from './PaymentScreen.js';
import { CustomerPicker } from './CustomerPicker.js';
import { ReceiptScreen } from './ReceiptScreen.js';
import { useBarcodeWedge } from './useBarcodeWedge.js';
/** The catalogue is refreshed every 15 minutes (ETag: unchanged → 304, nothing downloaded). */
const BOOTSTRAP_REFRESH_MS = 15 * 60 * 1000;
const NO_DEVICE_REASON = 'Payment is disabled: this branch has no initialized VSDC device.';
const BLOCKED_REASON = 'Payment is disabled: the VSDC is not answering, so no receipt can be issued (RRA).';
const trainingText = en.sales.training;
const rwf = (value) => `RWF ${formatAmount(value)}`;
const initials = (name) => name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
/**
 * Sales › POS (CMSR-49, RRA #19): the till. Barcode scan (keyboard wedge), search, quantities with up to
 * 3 decimals, discount %, price group, customer, payment screen; amounts show any length (≥ 13 digits).
 * Shortcuts: F2 search, F4 customer, F8 pay, Esc cancel / close. Selling always needs the API: the VSDC
 * signs before anything prints.
 */
export function PosPage({ trainingMode = false }) {
    const { user, activeBranchId, setActiveBranchId } = useAuth();
    const navigate = useNavigate();
    const bootstrap = useQuery({
        queryKey: ['pos', 'bootstrap', activeBranchId],
        queryFn: () => api.get('/api/v1/pos/bootstrap'),
        refetchInterval: BOOTSTRAP_REFRESH_MS,
        staleTime: BOOTSTRAP_REFRESH_MS,
    });
    const vsdc = useVsdcStatus({ api, getAccessToken: session.getAccessToken, enabled: Boolean(user), branchId: activeBranchId });
    const normalCart = useCart();
    const trainingCart = useTrainingCart();
    const cart = trainingMode ? trainingCart : normalCart;
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('');
    const [showClient, setShowClient] = useState(false);
    const [modal, setModal] = useState(null);
    const [held, setHeld] = useState([]);
    const [toast, setToast] = useState(null);
    const [payError, setPayError] = useState(null);
    const [paying, setPaying] = useState(false);
    const [sale, setSale] = useState(null);
    const [salePayments, setSalePayments] = useState([]);
    const [clientErrors, setClientErrors] = useState({});
    const searchRef = useRef(null);
    const pickerRef = useRef(null);
    const [fullScreen, setFullScreen] = useFullScreen();
    const data = bootstrap.data;
    const rates = useMemo(() => Object.fromEntries((data?.taxRates ?? []).map((rate) => [rate.code, rate.rate])), [data]);
    const priced = useMemo(() => (data ? priceCart(cart.lines, cart.priceGroup, rates) : null), [data, cart.lines, cart.priceGroup, rates]);
    const total = priced ? new Decimal(priced.totals.totAmt.toString()) : new Decimal(0);
    const byBarcode = useMemo(() => new Map((data?.items ?? []).filter((item) => item.barcode).map((item) => [item.barcode, item])), [data]);
    const show = useCallback((text, bad = false) => {
        setToast({ text, bad });
        setTimeout(() => setToast(null), 2500);
    }, []);
    // Never more goods in the cart than in stock (services have no stock); never a line of 0.
    const inCart = useCallback((itemId) => new Decimal(cart.lines.find((line) => line.item.id === itemId)?.qty || '0'), [cart.lines]);
    const addItem = useCallback((item, wanted = 1) => {
        if (trainingMode || item.availableQty === null) {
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
    }, [cart, inCart, show, trainingMode]);
    const setQty = (item, qty) => {
        if (!trainingMode && item.availableQty !== null && qty !== '' && new Decimal(qty || '0').greaterThan(item.availableQty)) {
            show(`Only ${formatQty(item.availableQty)} ${item.name} in stock`, true);
            cart.setQty(item.id, formatQty(item.availableQty));
            return;
        }
        cart.setQty(item.id, qty);
    };
    // Barcode: from the catalogue in memory; unknown codes are checked with the API before saying so.
    const scan = useCallback(async (code) => {
        const item = byBarcode.get(code);
        if (item) {
            addItem(item);
            setQuery('');
            return;
        }
        try {
            // A barcode added after the catalogue was loaded (refreshed every 15 min): ask the API.
            const found = await api.get(`/api/v1/items/lookup?barcode=${encodeURIComponent(code)}`);
            addItem({ ...found.item, availableQty: found.availableQty });
            setQuery('');
        }
        catch (error) {
            show(error instanceof ApiClientError && error.code === 'ITEM_INACTIVE' ? error.message : `Unknown barcode ${code}`, true);
        }
    }, [addItem, byBarcode, show]);
    useBarcodeWedge((code) => void scan(code), !modal && !sale);
    // Stock pre-check (CMSR-45): lines asking more than the stock turn red; the sale checks again.
    const stockLines = useDebouncedValue(cart.lines.filter((line) => Number(line.qty) > 0).map((line) => `${line.item.id}:${line.qty}`).join(','), 400);
    const stock = useQuery({
        queryKey: ['pos', 'stock', activeBranchId, stockLines],
        queryFn: () => api.get(`/api/v1/sales/stock-check?lines=${stockLines}`),
        enabled: !trainingMode && stockLines.length > 0,
        retry: false,
    });
    const short = new Map((trainingMode ? [] : stock.data?.lines ?? [])
        .filter((line) => !line.sufficient)
        .map((line) => [line.itemId, line]));
    const blockedReason = vsdc.noDevice ? NO_DEVICE_REASON : vsdc.health?.status === 'BLOCKED' ? BLOCKED_REASON : null;
    const canPay = cart.lines.length > 0 && Boolean(priced?.lines.every((line) => line.valid)) && !blockedReason;
    const maxDiscount = data?.canOverridePrice ? 100 : (data?.settings.maxLineDiscountPct ?? 0);
    const openPayment = useCallback(() => {
        if (!canPay)
            return;
        setPayError(null);
        setModal('payment');
    }, [canPay]);
    // F2 search · F4 customer · F8 pay · Esc closes the open screen, else cancels the sale.
    useEffect(() => {
        const onKey = (event) => {
            if (sale)
                return;
            if (event.key === 'F2') {
                event.preventDefault();
                searchRef.current?.focus();
            }
            else if (event.key === 'F4') {
                event.preventDefault();
                pickerRef.current?.open();
            }
            else if (event.key === 'F8') {
                event.preventDefault();
                openPayment();
            }
            else if (event.key === 'Escape') {
                if (modal)
                    setModal(null);
                else if (cart.lines.length > 0 &&
                    window.confirm(trainingMode ? 'Cancel this training sale and empty the cart?' : 'Cancel this sale and empty the cart?'))
                    cart.clear();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [cart, modal, openPayment, sale, trainingMode]);
    const pay = async (rows) => {
        setPaying(true);
        setPayError(null);
        setClientErrors({});
        try {
            const created = await api.postWithHeaders(trainingMode ? '/api/v1/training/sales/invoices' : '/api/v1/sales/invoices', {
                ...clientSectionToSale(cart.client),
                lines: cart.lines.map((line) => ({ itemId: line.item.id, qty: line.qty, discountRate: line.discountRate || undefined })),
                payments: rows.filter((row) => Number(row.amount) > 0).map((row) => ({ methodCd: row.methodCd, amount: row.amount, reference: row.reference || undefined })),
            }, { 'Idempotency-Key': cart.key });
            setModal(null);
            setSalePayments(rows);
            setSale(created);
        }
        catch (error) {
            // The cart stays as it is: fix and pay again (same key; a sale that was signed is never signed twice).
            setPayError(error);
            if (error instanceof ApiClientError) {
                const field = saleClientErrorField(error);
                if (field) {
                    setClientErrors({ [field]: error.message });
                    setShowClient(true);
                }
            }
        }
        finally {
            setPaying(false);
        }
    };
    const newSale = useCallback(() => {
        setSale(null);
        cart.clear();
        setShowClient(false);
        void bootstrap.refetch();
        setTimeout(() => searchRef.current?.focus(), 0);
    }, [bootstrap, cart]);
    const hold = async () => {
        if (cart.lines.length === 0)
            return;
        await holdCart({ lines: cart.lines, client: cart.client, priceGroup: cart.priceGroup });
        cart.clear();
        show('Sale on hold');
    };
    const openHeld = async () => {
        setHeld(await listHeldCarts());
        setModal('held');
    };
    const recall = async (id) => {
        if (cart.lines.length > 0)
            await holdCart({ lines: cart.lines, client: cart.client, priceGroup: cart.priceGroup });
        const cartBack = await recallCart(id);
        if (cartBack)
            cart.load(cartBack);
        setModal(null);
    };
    const exitTraining = () => {
        if (!window.confirm(trainingText.exitConfirm))
            return;
        trainingCart.clear();
        navigate('/sales/pos');
    };
    const categories = data?.categories.filter((row) => !row.parentId) ?? [];
    const text = query.trim().toLowerCase();
    const products = (data?.items ?? []).filter((item) => (!category || item.categoryId === category || data?.categories.find((row) => row.id === item.categoryId)?.parentId === category) &&
        (!text || item.name.toLowerCase().includes(text) || item.itemCd.toLowerCase().includes(text) || item.barcode?.includes(text)));
    const totalText = rwf(total);
    const cashierName = data?.cashier.fullName ?? user?.fullName ?? user?.username;
    const vsdcStatus = vsdc.noDevice ? 'NO_DEVICE' : (vsdc.health?.status ?? null);
    const customer = cart.client.customer;
    // Full screen: the till covers the whole window (sidebar and top bar hidden), like a POS terminal.
    return (_jsx(Can, { permission: trainingMode ? [PERMISSIONS.SALES_TRAINING] : POS_PERMISSIONS, fallback: _jsx("div", { className: "p-10 text-center text-slate-600", children: "You do not have permission to sell." }), children: _jsxs("div", { className: clsx('grid overflow-hidden bg-canvas text-slate-900', trainingMode ? 'grid-rows-[auto_auto_1fr]' : 'grid-rows-[auto_1fr]', fullScreen ? 'fixed inset-0 z-[45]' : 'h-full'), "data-fullscreen": fullScreen, children: [fullScreen ? (_jsxs("header", { className: "flex items-center gap-4 bg-gradient-to-r from-navy-900 to-navy-800 px-5 py-3 text-white", children: [_jsx(Logo, { tone: "light" }), _jsx("span", { className: "hidden h-6 w-px bg-white/25 sm:block", "aria-hidden": true }), _jsx("span", { className: "hidden text-lg font-medium text-white/85 sm:block", children: trainingMode ? trainingText.title : 'Point of sale' }), _jsxs("div", { className: "ml-auto flex items-center gap-4 text-sm", children: [_jsxs("label", { className: "flex items-center gap-1.5", children: [_jsx(MapPin, { className: "h-4 w-4 text-white/70", "aria-hidden": true }), _jsx("span", { className: "sr-only", children: "Branch" }), _jsx("select", { className: "rounded-lg border border-white/15 bg-navy-900/60 py-1.5 pl-2 pr-7 text-sm text-white", value: activeBranchId ?? '', onChange: (event) => {
                                                setActiveBranchId(event.target.value);
                                                cart.clear();
                                            }, children: (user?.branches ?? []).map((branch) => (_jsxs("option", { value: branch.id, children: [branch.name ?? branch.id, " ", branch.bhfId ? `· ${branch.bhfId}` : ''] }, branch.id))) })] }), _jsx("span", { className: "hidden h-6 w-px bg-white/20 md:block", "aria-hidden": true }), _jsxs("span", { className: "hidden items-center gap-1.5 md:flex", children: [_jsx(UserRound, { className: "h-4 w-4 text-white/70", "aria-hidden": true }), " Cashier: ", cashierName] }), _jsx(VsdcPill, { status: vsdcStatus }), trainingMode && (_jsx("button", { type: "button", onClick: exitTraining, className: "inline-flex h-9 items-center rounded-lg border border-orange-200 px-3 font-semibold text-orange-100 hover:bg-orange-500/20", children: trainingText.exit })), _jsxs("button", { type: "button", onClick: () => setFullScreen(false), className: "inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/20 px-3 font-semibold hover:bg-white/10", title: "Exit full screen", children: [_jsx(Minimize2, { className: "h-4 w-4", "aria-hidden": true }), " Exit full screen"] })] })] })) : (_jsxs("header", { className: "flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-2.5", children: [_jsx("h1", { className: "text-lg font-bold text-slate-900", children: trainingMode ? trainingText.title : 'Point of sale' }), _jsxs("span", { className: "hidden items-center gap-1.5 text-sm text-slate-600 md:flex", children: [_jsx(UserRound, { className: "h-4 w-4", "aria-hidden": true }), " Cashier: ", cashierName] }), _jsxs("div", { className: "ml-auto flex items-center gap-2", children: [_jsx("span", { className: "lg:hidden", children: _jsx(VsdcPill, { status: vsdcStatus }) }), _jsxs("button", { type: "button", onClick: () => setFullScreen(true), className: "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700", title: "Full screen (till mode)", children: [_jsx(Maximize2, { className: "h-4 w-4", "aria-hidden": true }), " Full screen"] }), trainingMode && (_jsx("button", { type: "button", onClick: exitTraining, className: "inline-flex h-9 items-center rounded-lg border border-orange-300 bg-orange-50 px-3 text-sm font-semibold text-orange-900 hover:bg-orange-100", children: trainingText.exit }))] })] })), trainingMode && (_jsxs("div", { role: "status", "data-testid": "training-mode-banner", className: "flex w-full items-center justify-center gap-3 bg-orange-500 px-4 py-2 text-center font-extrabold tracking-wide text-white", children: [_jsx("span", { children: trainingText.banner }), _jsx("span", { className: "font-semibold", children: trainingText.notOfficial })] })), _jsxs("main", { className: "grid min-h-0 grid-cols-[minmax(0,3fr)_minmax(320px,1fr)]", children: [_jsxs("section", { className: "flex min-h-0 flex-col px-4 pb-4 pt-4 xl:px-5", "aria-label": "Products", children: [_jsx("h2", { className: "text-2xl font-bold tracking-tight xl:text-3xl", children: "Products" }), _jsxs("label", { className: "mt-4 flex h-14 items-center gap-3 rounded-xl border-2 border-brand-500 bg-white px-4 focus-within:ring-4 focus-within:ring-brand-100", children: [_jsx(Barcode, { className: "h-6 w-6 text-slate-700", "aria-hidden": true }), _jsx("input", { ref: searchRef, "data-barcode": "true", autoFocus: true, "aria-label": "Scan barcode or search", placeholder: "Scan barcode or search \u00B7 F2", value: query, onChange: (event) => setQuery(event.target.value), onKeyDown: (event) => {
                                                if (event.key === 'Enter' && query.trim()) {
                                                    event.preventDefault();
                                                    const exact = byBarcode.get(query.trim());
                                                    if (exact || /^\d{6,}$/.test(query.trim()))
                                                        void scan(query.trim());
                                                    else if (products.length === 1) {
                                                        addItem(products[0]);
                                                        setQuery('');
                                                    }
                                                }
                                            }, className: "h-full min-w-0 flex-1 bg-transparent text-lg outline-none" }), _jsx(Search, { className: "h-5 w-5 text-slate-500", "aria-hidden": true })] }), _jsx("div", { className: "mt-3 flex gap-2 overflow-x-auto pb-1", role: "tablist", "aria-label": "Categories", children: [{ id: '', name: 'All' }, ...categories].map((row) => (_jsx("button", { type: "button", role: "tab", "aria-selected": category === row.id, onClick: () => setCategory(row.id), className: clsx('h-11 shrink-0 rounded-xl border px-5 font-semibold', category === row.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300'), children: row.name }, row.id || 'all'))) }), _jsxs("div", { className: "mt-3 grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 overflow-y-auto pb-2", children: [bootstrap.isLoading && _jsx("p", { className: "col-span-full py-10 text-center text-slate-500", children: "Loading the catalogue\u2026" }), bootstrap.isError && (_jsx("div", { className: "col-span-full", children: _jsx(ApiErrorAlert, { error: bootstrap.error }) })), data && products.length === 0 && _jsx("p", { className: "col-span-full py-10 text-center text-slate-500", children: "No product matches." }), products.slice(0, 200).map((item) => {
                                            const out = !trainingMode && item.availableQty !== null && new Decimal(item.availableQty).lessThanOrEqualTo(0);
                                            const qtyInCart = cart.lines.find((line) => line.item.id === item.id)?.qty;
                                            const selected = Boolean(qtyInCart);
                                            return (_jsxs("button", { type: "button", onClick: () => addItem(item), disabled: out, "aria-pressed": selected, "aria-label": `${item.name}${out ? ', out of stock' : ''}${selected ? `, ${qtyInCart} in the cart` : ''}`, className: clsx('relative flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55', 
                                                // An item already in the cart stays highlighted.
                                                selected ? 'border-brand-500 ring-2 ring-brand-200' : 'border-slate-200 enabled:hover:border-brand-300 enabled:hover:shadow-md'), "data-testid": "product-tile", children: [selected && (_jsx("span", { className: "absolute right-2 top-2 z-10 min-w-[24px] rounded-full bg-brand-600 px-1.5 py-0.5 text-center text-[11px] font-bold text-white", "data-testid": "tile-qty", children: formatQty(qtyInCart) })), _jsx("span", { className: clsx('flex h-24 items-center justify-center text-3xl font-bold', selected ? 'bg-brand-100 text-brand-700' : 'bg-gradient-to-br from-brand-50 to-slate-100 text-brand-700/70'), "aria-hidden": true, children: initials(item.name) }), _jsxs("span", { className: "flex flex-1 flex-col gap-1 p-3", children: [_jsx("span", { className: "line-clamp-2 font-medium leading-tight", children: item.name }), out ? (_jsx("span", { className: "text-[11px] font-medium text-red-600", children: "Out of stock" })) : (item.availableQty !== null && _jsxs("span", { className: "text-[11px] text-slate-500", children: [formatQty(item.availableQty), " in stock"] })), _jsx("span", { className: "mt-auto font-mono text-lg font-bold text-navy-800", children: rwf(priceOf(item, cart.priceGroup)) })] })] }, item.id));
                                        })] })] }), _jsxs("section", { className: "flex min-h-0 flex-col border-l border-slate-200 bg-white px-3 pb-3 pt-3", "aria-label": "Current sale", children: [blockedReason && (_jsxs("div", { role: "alert", "data-status": vsdc.health?.status ?? 'NO_DEVICE', className: "mb-2 flex items-start gap-2 rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white", children: [_jsx(ShieldAlert, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), " ", blockedReason] })), _jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsx("h2", { className: "text-xl font-bold tracking-tight", children: "Current sale" }), !trainingMode && _jsxs("div", { className: "flex gap-1.5", children: [_jsxs("button", { type: "button", onClick: () => void hold(), disabled: cart.lines.length === 0, title: "Hold this sale", className: "inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand-300 px-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-40", children: [_jsx(Pause, { className: "h-4 w-4", "aria-hidden": true }), " Hold"] }), _jsxs("button", { type: "button", onClick: () => void openHeld(), title: "Recall a held sale", className: "inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand-300 px-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50", children: [_jsx(RotateCcw, { className: "h-4 w-4", "aria-hidden": true }), " Recall"] })] })] }), _jsxs("div", { className: "mt-3 grid gap-2", children: [_jsx(CustomerPicker, { ref: pickerRef, value: customer, onChange: (picked) => {
                                                cart.setCustomer(picked);
                                                if (picked?.tin)
                                                    setShowClient(true);
                                            } }), _jsxs("label", { className: "relative flex h-11 items-center gap-3 rounded-xl border border-slate-300 bg-white px-4 hover:border-brand-300", children: [_jsx(Tag, { className: "h-4 w-4 shrink-0 text-slate-500", "aria-hidden": true }), _jsx("span", { className: "sr-only", children: "Price group" }), _jsxs("select", { "aria-label": "Price group", className: "h-full min-w-0 flex-1 appearance-none bg-transparent text-sm font-medium outline-none", value: cart.priceGroup ?? '', onChange: (event) => cart.setPriceGroup(event.target.value ? Number(event.target.value) : null), children: [_jsx("option", { value: "", children: "Retail price" }), PRICE_GROUPS.map((group) => (_jsxs("option", { value: group, children: ["Price group ", group] }, group)))] }), _jsx(ChevronDown, { className: "pointer-events-none h-4 w-4 text-slate-500", "aria-hidden": true })] })] }), _jsxs("div", { className: "mt-2 rounded-xl bg-slate-50", children: [_jsxs("button", { type: "button", onClick: () => setShowClient((open) => !open), "aria-expanded": showClient, className: "flex h-10 w-full items-center gap-2 px-3 text-left text-sm font-medium text-slate-700", children: [_jsx(ChevronDown, { className: clsx('h-4 w-4 transition', !showClient && '-rotate-90'), "aria-hidden": true }), " Client details", (cart.client.custTin || customer?.tin) && _jsx("span", { className: "ml-auto text-[11px] font-semibold text-brand-700", children: "Purchase code needed" })] }), showClient && (_jsx("div", { className: "px-2 pb-2", children: _jsx(ClientSection, { value: cart.client, onChange: cart.setClient, api: api, errors: clientErrors, requireMobile: data?.settings.requireMobileWithoutTin }) }))] }), _jsxs("ul", { className: "mt-2 min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200", "aria-label": "Cart lines", children: [priced?.lines.map((line) => {
                                            const shortage = short.get(line.item.id);
                                            return (_jsxs("li", { className: clsx('px-3 py-2', shortage && 'bg-red-50'), "data-testid": "cart-line", children: [_jsxs("div", { className: "flex items-start gap-2", children: [_jsxs("span", { className: "min-w-0 flex-1", children: [_jsxs("span", { className: "flex items-center gap-1.5", children: [_jsx("span", { className: "truncate text-sm font-semibold text-slate-900", children: line.item.name }), _jsx("span", { className: "shrink-0 rounded bg-slate-100 px-1 text-[10px] font-semibold text-slate-500", title: `Tax type ${line.item.taxTyCd}`, children: line.item.taxTyCd })] }), shortage && _jsxs("span", { className: "block text-[11px] font-semibold text-red-700", children: ["Only ", formatQty(shortage.available), " in stock"] })] }), _jsx("span", { className: "whitespace-nowrap font-mono text-sm font-bold text-slate-900", "data-testid": "line-total", children: formatAmount(line.total) }), _jsx("button", { type: "button", "aria-label": `Remove ${line.item.name}`, onClick: () => cart.remove(line.item.id), className: "-mr-1 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-red-500 hover:bg-red-50", children: _jsx(X, { className: "h-4 w-4" }) })] }), _jsxs("div", { className: "mt-1.5 flex items-center gap-2", children: [_jsxs("span", { className: "flex items-center rounded-lg border border-slate-300", children: [_jsx("button", { type: "button", "aria-label": `One less ${line.item.name}`, onClick: () => cart.step(line.item.id, -1), className: "flex h-9 w-8 items-center justify-center text-slate-600 hover:bg-slate-50", children: _jsx(Minus, { className: "h-4 w-4" }) }), _jsx("input", { "aria-label": `Quantity of ${line.item.name}`, inputMode: "decimal", value: line.qty, onChange: (event) => setQty(line.item, event.target.value), onBlur: () => !(Number(line.qty) > 0) && cart.remove(line.item.id), className: clsx('h-9 w-14 border-x border-slate-300 text-center font-mono text-sm', !line.valid && 'text-red-600') }), _jsx("button", { type: "button", "aria-label": `One more ${line.item.name}`, onClick: () => addItem(line.item), className: "flex h-9 w-8 items-center justify-center text-slate-600 hover:bg-slate-50", children: _jsx(Plus, { className: "h-4 w-4" }) })] }), _jsxs("span", { className: "min-w-0 flex-1 whitespace-nowrap text-xs text-slate-500", children: ["\u00D7 ", _jsx("span", { className: "font-mono", children: formatAmount(line.unitPrice) })] }), _jsxs("label", { className: "flex items-center gap-1 text-xs text-slate-500", title: maxDiscount === 0 ? 'Discounts need a manager' : `Up to ${maxDiscount} %`, children: [_jsx("input", { "aria-label": `Discount of ${line.item.name}`, inputMode: "decimal", placeholder: "0", disabled: maxDiscount === 0, value: line.discountRate, onChange: (event) => {
                                                                            const value = event.target.value;
                                                                            if (value !== '' && Number(value) > maxDiscount)
                                                                                return show(`Discounts above ${maxDiscount} % need a manager`, true);
                                                                            cart.setDiscount(line.item.id, value);
                                                                        }, className: "h-8 w-11 rounded-md border border-slate-300 text-center font-mono text-xs disabled:border-transparent disabled:bg-transparent" }), "%"] })] })] }, line.item.id));
                                        }), cart.lines.length === 0 && _jsx("li", { className: "px-4 py-10 text-center text-sm text-slate-500", children: "Scan a barcode or tap a product to start the sale." })] }), _jsxs("div", { className: "mt-2 rounded-2xl bg-brand-50/70 px-4 py-3", children: [_jsxs("div", { className: "flex items-baseline justify-between gap-2 text-sm text-slate-600", children: [_jsx("span", { className: "font-semibold text-slate-700", children: "Total due" }), priced && !priced.totals.totTaxAmt.isZero() && _jsxs("span", { className: "text-xs", children: ["incl. VAT ", formatAmount(priced.totals.totTaxAmt)] })] }), _jsx(FitText, { max: 34, min: 14, className: "font-bold tracking-tight text-slate-900", testId: "total-due", children: totalText }), _jsxs("button", { type: "button", onClick: openPayment, disabled: !canPay, title: blockedReason ?? undefined, className: "mt-2 inline-flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-b from-brand-600 to-brand-700 text-xl font-bold text-white shadow-sm hover:from-brand-500 hover:to-brand-600 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300", children: [_jsx(CreditCard, { className: "h-6 w-6", "aria-hidden": true }), " Pay \u00B7 F8"] })] })] })] }), modal === 'payment' && (_jsx(PaymentScreen, { total: total, methods: data?.paymentMethods.length ? data.paymentMethods : [{ cd: '01', name: 'CASH' }], paying: paying, error: payError, blockedReason: blockedReason, onPay: (rows) => void pay(rows), onClose: () => setModal(null) })), modal === 'held' && (_jsx("div", { className: "fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4", onMouseDown: () => setModal(null), children: _jsxs("div", { role: "dialog", "aria-modal": "true", "aria-label": "Held sales", className: "grid w-full max-w-md gap-3 rounded-2xl bg-white p-6 shadow-pop", onMouseDown: (event) => event.stopPropagation(), children: [_jsx("h2", { className: "text-xl font-bold", children: "Held sales" }), held.length === 0 && _jsx("p", { className: "text-slate-500", children: "No sale on hold." }), held.map((row) => (_jsxs("button", { type: "button", onClick: () => void recall(row.id), className: "rounded-xl border border-slate-200 px-4 py-3 text-left hover:border-brand-300", children: [_jsx("span", { className: "block font-semibold", children: row.label }), _jsxs("span", { className: "text-sm text-slate-500", children: [row.lines.length, " line", row.lines.length === 1 ? '' : 's', " \u00B7 held ", new Date(row.heldAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })] })] }, row.id)))] }) })), sale && _jsx(ReceiptScreen, { sale: sale, payments: salePayments, methods: data?.paymentMethods ?? [], cashier: cashierName, onNewSale: newSale, trainingMode: trainingMode }), toast && (_jsx("div", { role: "status", className: clsx('fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-xl px-5 py-3 font-semibold text-white shadow-pop', toast.bad ? 'bg-red-600' : 'bg-navy-900'), children: toast.text }))] }) }));
}
export function TrainingPosPage() {
    return _jsx(PosPage, { trainingMode: true });
}
/**
 * Till mode: the page covers the window and the browser goes full screen (when it allows it). Leaving the
 * browser's full screen (Esc) leaves till mode too.
 */
function useFullScreen() {
    const [on, setOn] = useState(false);
    useEffect(() => {
        const sync = () => {
            if (!document.fullscreenElement)
                setOn(false);
        };
        document.addEventListener('fullscreenchange', sync);
        return () => document.removeEventListener('fullscreenchange', sync);
    }, []);
    const set = useCallback((next) => {
        setOn(next);
        if (next && !document.fullscreenElement)
            void document.documentElement.requestFullscreen?.().catch(() => undefined);
        if (!next && document.fullscreenElement)
            void document.exitFullscreen().catch(() => undefined);
    }, []);
    return [on, set];
}
function priceOf(item, group) {
    const level = group ? item[`priceL${group}`] : null;
    return level && Number(level) > 0 ? level : item.defaultPrice;
}
function VsdcPill({ status }) {
    if (!status)
        return null;
    const ok = status === 'OK';
    const label = { OK: 'VSDC Ready', DEGRADED: 'VSDC slow', BLOCKED: 'VSDC blocked', NO_DEVICE: 'No VSDC device' }[status];
    return (_jsxs("span", { role: "status", "data-vsdc": status, className: clsx('inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold', ok ? 'bg-emerald-500/90 text-white' : status === 'DEGRADED' ? 'bg-amber-400 text-amber-950' : 'bg-red-600 text-white'), children: [ok ? _jsx(ShieldCheck, { className: "h-4 w-4", "aria-hidden": true }) : _jsx(ShieldAlert, { className: "h-4 w-4", "aria-hidden": true }), " ", label] }));
}
//# sourceMappingURL=PosPage.js.map