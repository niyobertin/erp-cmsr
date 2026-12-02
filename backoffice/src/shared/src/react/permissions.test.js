import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { screen } from '@testing-library/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { Can, PermissionProvider } from './permissions.js';
afterEach(cleanup);
describe('<Can>', () => {
    it('shows children only when the user holds the permission', () => {
        render(_jsxs(PermissionProvider, { permissions: ['sales.create'], children: [_jsx(Can, { permission: "sales.create", children: _jsx("span", { children: "sell" }) }), _jsx(Can, { permission: "sales.refund", fallback: _jsx("span", { children: "no refund" }), children: _jsx("span", { children: "refund" }) }), _jsx(Can, { permission: ['stock.adjust', 'sales.create'], children: _jsx("span", { children: "either" }) })] }));
        expect(screen.queryByText('sell')).not.toBeNull();
        expect(screen.queryByText('refund')).toBeNull();
        expect(screen.queryByText('no refund')).not.toBeNull();
        expect(screen.queryByText('either')).not.toBeNull();
    });
    it('shows nothing without a provider', () => {
        render(_jsx(Can, { permission: "audit.view", children: _jsx("span", { children: "audit" }) }));
        expect(screen.queryByText('audit')).toBeNull();
    });
});
//# sourceMappingURL=permissions.test.js.map