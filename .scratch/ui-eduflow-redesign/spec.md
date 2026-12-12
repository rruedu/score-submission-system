# Spec: EDU FLOW RRU-Inspired UI Redesign

- **Status:** `ready-for-agent`
- **Reference:** `EDU FLOW RRU` Web App (`1BYmLH1szE_oPIH5qGv_hPaAnNf0SPFxUS_nBo3ZEWPgm5PLLm6Wpfhv3`)
- **Domain Glossary:** Strictly preserves `CONTEXT.md` canonical terms (`ระบบส่งผลคะแนน`, `รายวิชาที่สอน`, `ทะเบียนนักเรียนกลาง`, `ภาคเรียนและช่วงคะแนน`, `กรอกและนำเข้าคะแนน`, `พิมพ์รายงานคะแนน`, `ตั้งค่าโรงเรียน`, `ข้อมูลโรงเรียน`).

## Agreed Design Decisions (Q1–Q6)

1. **Sidebar-First App Shell & Mobile Drawer (Q1)**
   - Sticky full-height white left Sidebar (`272px` wide on desktop) with soft lavender-purple border (`#ede9fe`) on a `#faf7fd` lavender-tinted page canvas (`color: #1e1b4b`).
   - Slim compact top utility bar on the right (`app-topbar`) showing mobile menu toggle (hamburger button on `< 1024px`), current section title, role pill badge, account name, `เปลี่ยนรหัสผ่าน`, and `ออกจากระบบ`.
   - Collapsible slide-out Sidebar drawer with translucent backdrop on mobile viewports (`< 1024px`), closing automatically when a nav item is chosen or backdrop/close button is clicked.
   - Sidebar menu links (`.nav-item`) use rounded-2xl pill geometry (`border-radius: 1rem`), leading icons, smooth hover shift (`translateX(3px)`), and active 3-stop gradient (`linear-gradient(135deg, #9333ea 0%, #c026d3 50%, #db2777 100%)`) with white text/icon and soft purple glow (`0 4px 12px rgba(168, 85, 247, 0.25)`).

2. **Typography & Inline SVG Icons (Q2)**
   - Load Google Fonts **Kanit** (`300;400;500;600;700`) for all screen UI elements (`body, input, select, textarea, button`) and **Sarabun** (`300;400;500;600;700`) for printable Score Reports (`'TH Sarabun New', 'TH SarabunPSK', 'Sarabun', sans-serif`) in `frontend/index.html` with `preconnect` links and safe system font fallbacks.
   - Add crisp inline SVG icons (`frontend/src/app/Icons.tsx`, no external CDN dependency) on sidebar navigation items, topbar controls, login card, home overview KPI/shortcut cards, and camera logo shortcut.
   - Style SweetAlert2 popups with `Kanit`, `border-radius: 1.25rem`, and matching `#9333ea` primary confirm color.

3. **Home Overview Dashboard (Q3)**
   - Upgrade the post-login `'home'` section into an EDU FLOW RRU-style **Home Overview** (`HomeOverviewView.tsx`):
     - 3-stop purple-magenta-pink Hero Banner greeting (`ยินดีต้อนรับ, {account.fullName}`) displaying role & username and active Academic Term pill.
     - Active Academic Term & Grading Period status cards:
       - For **Admin**: shows all 4 Grading Periods (`ก่อนกลางภาค`, `กลางภาค`, `หลังกลางภาค`, `ปลายภาค`) with live status badges (`ยังไม่เปิด`, `เปิดให้กรอก`, `ล็อกแล้ว`) plus quick-action shortcut cards (`จัดการบัญชีครู`, `ภาคเรียนและช่วงคะแนน`, `ทะเบียนนักเรียนกลาง`, `แดชบอร์ดและส่งออกข้อมูล`, `ตั้งค่าโรงเรียน`).
       - For **Teacher**: strictly enforces `CONTEXT.md` visibility invariant — renders ONLY visible periods (`open` / `locked`, never `hidden`), displays clear empty-state message when no period is open yet, plus quick-action shortcut cards (`รายวิชาที่สอน`, `กรอกและนำเข้าคะแนน`, `พิมพ์รายงานคะแนน`).
   - Add `"ภาพรวมระบบ"` as the top link in Sidebar `เมนูหลัก` so users can return to Home Overview anytime.

4. **Brand Header, Camera Quick-Edit & Login Card (Q4 & Q5)**
   - Sidebar Brand Header & Login Page feature a rounded-2xl `.bg-gradient-flow` badge displaying either the uploaded School Logo (`logoDataUrl`) or a graduation-cap icon fallback, paired with gradient brand heading **`SCORE FLOW`** + version pill (`v2.0`) and subtitle showing `schoolProfile.schoolName` (or `ระบบส่งผลคะแนน` fallback).
   - For **Admin** users, render a compact camera edit button (`title="เปลี่ยนโลโก้โรงเรียน"`) overlapping the bottom-right corner of the Sidebar logo badge that jumps straight to the `ตั้งค่าโรงเรียน` (`school`) section.
   - Keep `ระบบส่งผลคะแนน` visible on the Login heading (`#login-heading`) and preserve all existing labels/button names so existing accessibility and test expectations remain intact.

5. **A4 Paper-Canvas Score Report Preview & Print (Q6)**
   - Style the on-screen preview in `ScoreReportView` (Class Summary & Individual Slips) with `.paper-canvas` (white A4-proportioned sheet with crisp subtle elevation and **Sarabun** font) so teachers see exact print typography before printing.
   - Under `@media print`: hide `.app-sidebar`, `.sidebar-backdrop`, `.app-topbar`, `.no-print`, `.swal2-container`; reset `.paper-canvas` shadow/margins to clean full-width white A4 output in **Sarabun** (`#000000` ink, crisp table borders, preserving full-color school logo).
