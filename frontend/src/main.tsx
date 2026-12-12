import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpApiClient } from './api/httpApiClient.js';
import { App } from './app/App.js';
import './styles.css';

const gasWebAppUrl = import.meta.env.VITE_GAS_WEB_APP_URL?.trim();

function MissingConfigPage() {
  return (
    <main className="auth-layout">
      <section className="card auth-card" role="alert">
        <h1>ยังไม่ได้ตั้งค่าการเชื่อมต่อระบบ</h1>
        <p className="subtitle">
          กรุณากำหนดค่า <code>VITE_GAS_WEB_APP_URL</code> สำหรับเชื่อมต่อกับ Google
          Apps Script Web App
        </p>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {gasWebAppUrl ? (
      <App api={createHttpApiClient(gasWebAppUrl)} />
    ) : (
      <MissingConfigPage />
    )}
  </StrictMode>,
);
