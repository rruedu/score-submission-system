import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpApiClient } from './api/httpApiClient.js';
import { createInMemoryApiClient } from './api/inMemoryApiClient.js';
import { App } from './app/App.js';
import './styles.css';

const gasWebAppUrl = import.meta.env.VITE_GAS_WEB_APP_URL?.trim();

const apiClient = gasWebAppUrl
  ? createHttpApiClient(gasWebAppUrl)
  : createInMemoryApiClient([
      {
        id: 'demo-admin',
        username: 'admin',
        password: 'Admin@1234',
        fullName: 'ฝ่ายวิชาการ (โหมดทดสอบ)',
        role: 'admin',
      },
    ]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={apiClient} />
  </StrictMode>,
);
