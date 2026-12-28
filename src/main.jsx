import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isSupabaseConfigured } from './lib/supabaseClient';
import { ErrorState } from './components/ui/States';
import { errors } from './i18n/he';
import './styles/global.css';
import { installCopyListener } from './lib/copyPrints';

// M18: copies inside the app leave a fingerprint, so a later paste of them is not counted as "from outside"
installCopyListener();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isSupabaseConfigured ? <App /> : <ErrorState fullPage message={errors.missingEnv} />}
  </StrictMode>,
);
