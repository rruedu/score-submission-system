import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpApiClient } from './api/httpApiClient.js';
import { MissingConfigPage } from './app/MissingConfigPage.js';
import { StudentPortalApp } from './student/StudentPortalApp.js';
import './styles.css';

const gasWebAppUrl = import.meta.env.VITE_GAS_WEB_APP_URL?.trim();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {gasWebAppUrl ? (
      <StudentPortalApp api={createHttpApiClient(gasWebAppUrl)} />
    ) : (
      <MissingConfigPage />
    )}
  </StrictMode>,
);
