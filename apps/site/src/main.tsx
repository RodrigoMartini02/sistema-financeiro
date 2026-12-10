import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SiteApp } from './SiteApp';
import { startGoogleLoginReturn } from './services/authService';
import '@ui/styles/globals.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

const googleLogin = startGoogleLoginReturn();

createRoot(root).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <SiteApp googleLogin={googleLogin} />
    </QueryClientProvider>
  </React.StrictMode>,
);
