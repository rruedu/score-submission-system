export function MissingConfigPage() {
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
