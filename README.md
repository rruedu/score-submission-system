# ระบบส่งผลคะแนน (Score Submission System)

ระบบส่งผลคะแนนก่อนกลางภาค กลางภาค หลังกลางภาค และปลายภาค สำหรับครูและฝ่ายวิชาการ (Frontend บน GitHub Pages + Backend บน Google Apps Script และ Google Sheets)

**ผู้พัฒนาระบบ:** ครูไตรรัตน์ จันทร์มาศ

## โครงสร้างโปรเจกต์

- `shared/` — ประเภทข้อมูลกลางและ `ApiClient` interface
- `frontend/` — เว็บแอป Vite + React + TypeScript (deploy ขึ้น GitHub Pages)
- `gas/` — โค้ด Google Apps Script (TypeScript bundle ออกเป็น `gas/dist/Code.js`)

## คำสั่งพัฒนาและทดสอบ

```bash
npm install
npm run typecheck
npm test
npm run build
```

## การตั้งค่าและ Deploy Google Apps Script (Backend)

1. สร้าง/Build ไฟล์สำหรับ GAS:
   ```bash
   npm run build:gas
   ```
2. Push โค้ดขึ้น Apps Script ด้วย `clasp` (จากโฟลเดอร์ `gas/` ที่มี `.clasp.json`):
   ```bash
   cd gas && clasp login && clasp push
   ```
3. (ทางเลือกสำหรับความปลอดภัย) ใน Apps Script **Project Settings → Script Properties** สามารถกำหนดค่า:
   - `SPREADSHEET_ID` (ค่าเริ่มต้นคือ ID ของชีทหลักที่ผูกไว้)
   - `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_ADMIN_FULL_NAME`
4. รันฟังก์ชัน **`setupWorkbook()`** ใน Apps Script Editor 1 ครั้ง เพื่อสร้างแท็บทั้ง 8 (`Users`, `Terms`, `PeriodControls`, `Students`, `TeachingAssignments`, `Scores`, `Sessions`, `AuditLogs`) และบัญชี Admin ตั้งต้น
5. กด **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - คัดลอก **Web app URL** (`/exec`) ไปใช้งาน *(ทุกครั้งที่แก้โค้ด GAS ต้อง Deploy เป็น Version ใหม่เพื่อให้ Web app URL อัปเดตตาม)*

## การตั้งค่า GitHub Pages (Frontend)

1. ใน GitHub Repository (`rruedu/score-submission-system`) ไปที่ **Settings → Secrets and variables → Actions → Variables**
2. เพิ่ม Variable ชื่อ `VITE_GAS_WEB_APP_URL` โดยใส่ Web app URL ที่ได้จาก GAS
3. เปิด GitHub Pages โดยตั้ง **Source** เป็น **GitHub Actions** — ทุกครั้งที่ push ขึ้น `main` workflow จะรัน typecheck, test, build และ deploy ขึ้น GitHub Pages อัตโนมัติ
