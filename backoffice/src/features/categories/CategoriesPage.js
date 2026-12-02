import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronDown, ChevronRight, FolderTree, GripVertical, Pencil, Plus, Power, PowerOff, } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, ITEM_READ_PERMISSIONS, PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { CategorySelect } from './CategorySelect.js';
import { useCategories, useCreateCategory, useSetCategoryActive, useUpdateCategory, } from './api.js';
const t = en.categories;
const DRAG_TYPE = 'application/x-cmsr-category';
const errorText = (caught) => caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error;
/** Catalogue > Categories (CMSR-36): the category tree with add, rename, move (drag or form) and deactivate. */
export function CategoriesPage() {
    const canManage = usePermission(PERMISSIONS.ITEMS_MANAGE);
    const [showInactive, setShowInactive] = useState(false);
    const [editing, setEditingState] = useState(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    // The drawer keeps its last content while it slides out; a new seq gives a fresh form each time.
    const setEditing = (next) => {
        setEditingState((current) => ({ ...next, seq: (current?.seq ?? 0) + 1 }));
        setDrawerOpen(true);
    };
    const [dropTarget, setDropTarget] = useState(null);
    const categories = useCategories(showInactive);
    const update = useUpdateCategory();
    const toast = useToast();
    const move = async (category, parentId) => {
        if (category.parentId === parentId || category.id === parentId)
            return;
        try {
            await update.mutateAsync({ id: category.id, name: category.name, parentId });
            toast.success(t.moved(category.name));
        }
        catch (caught) {
            toast.error(errorText(caught));
        }
    };
    const findNode = (id, nodes = categories.data ?? []) => {
        for (const node of nodes) {
            if (node.id === id)
                return node;
            const found = findNode(id, node.children);
            if (found)
                return found;
        }
        return null;
    };
    const onDrop = (event, parentId) => {
        event.preventDefault();
        setDropTarget(null);
        const node = findNode(event.dataTransfer.getData(DRAG_TYPE));
        if (node)
            void move(node, parentId);
    };
    const allowDrop = (event, target) => {
        if (!canManage || !event.dataTransfer.types.includes(DRAG_TYPE))
            return;
        event.preventDefault();
        setDropTarget(target);
    };
    return (_jsx(Can, { permission: ITEM_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(FolderTree, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canManage && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => setEditing({ mode: 'create', parentId: null }), children: t.add })) }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4", children: [_jsx("p", { className: "text-sm text-slate-500", children: canManage ? t.dragHint : t.readHint }), _jsxs("label", { className: "flex items-center gap-2 text-sm text-slate-600", children: [_jsx("input", { type: "checkbox", checked: showInactive, onChange: (event) => setShowInactive(event.target.checked) }), t.showInactive] })] }), _jsxs("div", { className: "p-3", children: [categories.isLoading && _jsx(LoadingState, {}), categories.isError && _jsx(ErrorState, { onRetry: () => void categories.refetch() }), categories.data?.length === 0 && _jsx(EmptyState, { message: t.empty }), categories.data && categories.data.length > 0 && (_jsxs(_Fragment, { children: [_jsx("ul", { role: "tree", "aria-label": t.title, className: "space-y-0.5", children: categories.data.map((node) => (_jsx(TreeNode, { node: node, depth: 0, canManage: canManage, dropTarget: dropTarget, onAllowDrop: allowDrop, onLeave: () => setDropTarget(null), onDrop: onDrop, onAdd: (parentId) => setEditing({ mode: 'create', parentId }), onEdit: (category) => setEditing({ mode: 'edit', category }) }, node.id))) }), canManage && (_jsx("div", { onDragOver: (event) => allowDrop(event, 'root'), onDragLeave: () => setDropTarget(null), onDrop: (event) => onDrop(event, null), className: clsx('mt-3 rounded-lg border border-dashed px-4 py-3 text-center text-sm transition', dropTarget === 'root'
                                                ? 'border-brand-400 bg-brand-50 text-brand-700'
                                                : 'border-slate-200 text-slate-400'), children: t.dropTopLevel }))] }))] })] }), editing && (_jsx(CategoryDrawer, { open: drawerOpen, editing: editing, onClose: () => setDrawerOpen(false) }, editing.seq))] }) }));
}
function TreeNode({ node, depth, canManage, dropTarget, onAllowDrop, onLeave, onDrop, onAdd, onEdit, }) {
    const [open, setOpen] = useState(true);
    const setActive = useSetCategoryActive();
    const toast = useToast();
    const hasChildren = node.children.length > 0;
    const toggleActive = async () => {
        try {
            const saved = await setActive.mutateAsync({ id: node.id, active: !node.active });
            toast.success(saved.active ? t.activated(saved.name) : t.deactivated(saved.name));
        }
        catch (caught) {
            toast.error(errorText(caught));
        }
    };
    return (_jsxs("li", { role: "treeitem", "aria-expanded": hasChildren ? open : undefined, "aria-selected": false, children: [_jsxs("div", { draggable: canManage, onDragStart: (event) => {
                    event.dataTransfer.setData(DRAG_TYPE, node.id);
                    event.dataTransfer.effectAllowed = 'move';
                }, onDragOver: (event) => {
                    event.stopPropagation();
                    onAllowDrop(event, node.id);
                }, onDragLeave: onLeave, onDrop: (event) => {
                    event.stopPropagation();
                    onDrop(event, node.id);
                }, style: { paddingLeft: `${depth * 24 + 8}px` }, className: clsx('group flex items-center gap-2 rounded-lg py-2 pr-2 transition', dropTarget === node.id ? 'bg-brand-50 ring-2 ring-brand-300' : 'hover:bg-slate-50', !node.active && 'text-slate-400'), children: [canManage && _jsx(GripVertical, { className: "h-4 w-4 cursor-grab text-slate-300", "aria-hidden": true }), _jsx("button", { type: "button", "aria-label": open ? t.collapse(node.name) : t.expand(node.name), className: clsx('rounded p-0.5 text-slate-500 hover:bg-slate-100', !hasChildren && 'invisible'), onClick: () => setOpen((value) => !value), children: open ? _jsx(ChevronDown, { className: "h-4 w-4" }) : _jsx(ChevronRight, { className: "h-4 w-4" }) }), _jsx("span", { className: clsx('flex-1 truncate text-sm font-medium', node.active ? 'text-slate-900' : 'text-slate-400'), children: node.name }), _jsx("span", { className: "text-xs text-slate-400", children: t.itemCount(node.itemCount) }), !node.active && _jsx(Badge, { tone: "slate", children: en.common.inactive }), canManage && (_jsxs("span", { className: "flex gap-1", children: [node.active && (_jsx(IconButton, { label: t.addChild(node.name), onClick: () => onAdd(node.id), children: _jsx(Plus, { className: "h-4 w-4" }) })), _jsx(IconButton, { label: t.edit(node.name), onClick: () => onEdit(node), children: _jsx(Pencil, { className: "h-4 w-4" }) }), _jsx(IconButton, { label: node.active ? t.deactivate(node.name) : t.activate(node.name), disabled: setActive.isPending, onClick: () => void toggleActive(), children: node.active ? _jsx(PowerOff, { className: "h-4 w-4" }) : _jsx(Power, { className: "h-4 w-4" }) })] }))] }), hasChildren && open && (_jsx("ul", { role: "group", className: "space-y-0.5", children: node.children.map((child) => (_jsx(TreeNode, { node: child, depth: depth + 1, canManage: canManage, dropTarget: dropTarget, onAllowDrop: onAllowDrop, onLeave: onLeave, onDrop: onDrop, onAdd: onAdd, onEdit: onEdit }, child.id))) }))] }));
}
function IconButton({ label, onClick, disabled, children, }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-brand-300 hover:text-brand-600 disabled:opacity-40", children: children }));
}
/** Add or edit (rename / move) a category. Server errors (cycle, duplicate name) show on the field. */
function CategoryDrawer({ open, editing, onClose, }) {
    const create = useCreateCategory();
    const update = useUpdateCategory();
    const toast = useToast();
    const [name, setName] = useState(editing.mode === 'edit' ? editing.category.name : '');
    const [parentId, setParentId] = useState(editing.mode === 'edit' ? (editing.category.parentId ?? '') : (editing.parentId ?? ''));
    const [error, setError] = useState(null);
    const pending = create.isPending || update.isPending;
    const submit = async (event) => {
        event.preventDefault();
        if (!name.trim())
            return setError({ field: 'name', message: t.nameRequired });
        try {
            if (editing.mode === 'create') {
                const saved = await create.mutateAsync({ name: name.trim(), parentId: parentId || null });
                toast.success(t.created(saved.name));
            }
            else {
                const saved = await update.mutateAsync({
                    id: editing.category.id,
                    name: name.trim(),
                    parentId: parentId || null,
                });
                toast.success(t.saved(saved.name));
            }
            onClose();
        }
        catch (caught) {
            const field = caught instanceof ApiClientError &&
                caught.details?.field === 'parentId'
                ? 'parentId'
                : 'name';
            setError({ field, message: errorText(caught) });
        }
    };
    return (_jsx(Drawer, { open: open, onClose: onClose, title: editing.mode === 'create' ? t.add : t.editTitle, className: "max-w-md", children: _jsxs("form", { className: "space-y-5 p-5", onSubmit: (event) => void submit(event), noValidate: true, children: [_jsx(Field, { label: t.name, required: true, error: error?.field === 'name' ? error.message : undefined, children: _jsx("input", { className: "field-input", autoFocus: true, maxLength: 100, value: name, onChange: (event) => setName(event.target.value) }) }), _jsx(Field, { label: t.parent, error: error?.field === 'parentId' ? error.message : undefined, hint: t.parentHint, children: _jsx(CategorySelect, { value: parentId, onChange: setParentId, emptyLabel: t.topLevel, "aria-label": t.parent, invalid: error?.field === 'parentId' }) }), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", type: "button", onClick: onClose, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: pending, children: en.common.save })] })] }) }));
}
//# sourceMappingURL=CategoriesPage.js.map