import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRoot, createQueryClient } from './AppRoot';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppRoot queryClient={createQueryClient()} />
  </StrictMode>,
);
