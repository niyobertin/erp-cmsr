import { jsx as _jsx } from "react/jsx-runtime";
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app.js';
import { ConfirmProvider } from './components/ui/ConfirmDialog.js';
import { ToastProvider } from './components/ui/Toast.js';
import { AuthProvider } from './features/auth/AuthProvider.js';
import './index.css';
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
ReactDOM.createRoot(document.getElementById('root')).render(_jsx(React.StrictMode, { children: _jsx(QueryClientProvider, { client: queryClient, children: _jsx(BrowserRouter, { children: _jsx(ToastProvider, { children: _jsx(ConfirmProvider, { children: _jsx(AuthProvider, { children: _jsx(App, {}) }) }) }) }) }) }));
//# sourceMappingURL=main.js.map