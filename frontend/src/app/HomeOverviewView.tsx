import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type ApiClient,
  type AuthenticatedAccount,
  type GradingPeriodStatus,
  type SchoolProfile,
} from '@shared/index.js';
import {
  ArrowRightIcon,
  BookOpenIcon,
  BuildingSchoolIcon,
  CalendarCheckIcon,
  ChartPieIcon,
  GridEditIcon,
  PrinterIcon,
  SignatureIcon,
  StudentsIcon,
  UsersGearIcon,
} from './Icons.js';
import type { DashboardSection } from './DashboardShell.js';
import { useAcademicTerms } from './useAcademicTerms.js';

interface HomeOverviewViewProps {
  api: ApiClient;
  token: string;
  account: AuthenticatedAccount;
  schoolProfile: SchoolProfile;
  onNavigate: (section: DashboardSection) => void;
}

const STATUS_META: Record<
  GradingPeriodStatus,
  { label: string; className: string }
> = {
  open: { label: 'เปิดรับ', className: 'badge badge-open' },
  locked: { label: 'ปิดรับแล้ว', className: 'badge badge-warn' },
  hidden: { label: 'ยังไม่เปิด', className: 'badge badge-muted' },
};

const ADMIN_SHORTCUTS = [
  {
    section: 'terms' as const,
    title: 'เปิด–ปิดภาคเรียนและช่วงคะแนน',
    description: 'สร้างภาคเรียนและกำหนดสถานะเปิดรับหรือปิดรับช่วงคะแนนทั้ง 4 ช่วง',
    accent: 'shortcut-icon-purple',
    Icon: CalendarCheckIcon,
  },
  {
    section: 'students' as const,
    title: 'จัดการทะเบียนนักเรียนกลาง',
    description: 'นำเข้าข้อมูลนักเรียนรายห้องจาก Excel/CSV หรือปรับปรุงสถานะนักเรียน',
    accent: 'shortcut-icon-pink',
    Icon: StudentsIcon,
  },
  {
    section: 'dashboard' as const,
    title: 'แดชบอร์ดติดตามและส่งออกข้อมูล',
    description: 'ดูสถานะส่งคะแนนทุกรายวิชาที่สอน ปลดล็อกเฉพาะรายวิชาที่สอน และส่งออกไฟล์สรุป',
    accent: 'shortcut-icon-emerald',
    Icon: ChartPieIcon,
  },
  {
    section: 'reports' as const,
    title: 'พิมพ์ใบแจ้งผลคะแนนรายบุคคล',
    description: 'เลือกห้องเรียนเพื่อพิมพ์คะแนนรวมทุกรายวิชาของนักเรียนแต่ละคนสำหรับรายงานผู้ปกครอง',
    accent: 'shortcut-icon-emerald',
    Icon: PrinterIcon,
  },
  {
    section: 'teachers' as const,
    title: 'สร้างและจัดการบัญชีครู',
    description: 'สร้างบัญชีครู นำเข้าข้อมูลครู และรีเซ็ตรหัสผ่าน',
    accent: 'shortcut-icon-indigo',
    Icon: UsersGearIcon,
  },
  {
    section: 'school' as const,
    title: 'อัปโหลดโลโก้และตั้งค่าโรงเรียน',
    description: 'ตั้งค่าข้อมูลโรงเรียนและตราโรงเรียนสำหรับแสดงบนหน้าเว็บและหัวรายงานคะแนน',
    accent: 'shortcut-icon-amber',
    Icon: BuildingSchoolIcon,
  },
] as const;

const TEACHER_SHORTCUTS = [
  {
    section: 'assignments' as const,
    title: 'ตั้งค่ารายวิชาที่สอน',
    description: 'เลือกระดับชั้น/ห้องเรียน กำหนดรหัสและชื่อรายวิชาที่สอน พร้อมคะแนนเต็ม 4 ช่วงรวม 100',
    accent: 'shortcut-icon-purple',
    Icon: BookOpenIcon,
  },
  {
    section: 'scores' as const,
    title: 'เปิดตารางกรอกและนำเข้าคะแนน',
    description: 'กรอกคะแนนแบบตารางออนไลน์ ดาวน์โหลดแบบฟอร์ม หรืออัปโหลดไฟล์ตรวจสอบอัตโนมัติ',
    accent: 'shortcut-icon-pink',
    Icon: GridEditIcon,
  },
  {
    section: 'reports' as const,
    title: 'ดูพรีวิวและพิมพ์รายงานคะแนน',
    description: 'พิมพ์ใบแจ้งผลคะแนนรายบุคคลรวมทุกรายวิชา (รายห้อง) หรือรายงานคะแนนรายวิชาที่สอน',
    accent: 'shortcut-icon-emerald',
    Icon: PrinterIcon,
  },
  {
    section: 'signature' as const,
    title: 'ตั้งค่าลายเซ็นของฉัน',
    description: 'วาดหรืออัปโหลดลายเซ็นอิเล็กทรอนิกส์สำหรับลงนามในใบแจ้งผลคะแนนรายบุคคล',
    accent: 'shortcut-icon-amber',
    Icon: SignatureIcon,
  },
] as const;

export function HomeOverviewView({
  api,
  token,
  account,
  schoolProfile,
  onNavigate,
}: HomeOverviewViewProps) {
  const { terms, termsLoading } = useAcademicTerms(api, token);
  const displayTerm = terms.find((t) => t.isActive) ?? terms[0] ?? null;
  const isAdmin = account.role === 'admin';
  const roleLabel = isAdmin ? 'แอดมิน' : 'ครู';
  const shortcuts = isAdmin ? ADMIN_SHORTCUTS : TEACHER_SHORTCUTS;

  const visiblePeriods = displayTerm
    ? isAdmin
      ? GRADING_PERIOD_ORDER.map((periodKey) => {
          const found = displayTerm.periodControls.find(
            (p) => p.periodKey === periodKey,
          );
          return {
            periodKey,
            status: (found?.status ?? 'hidden') as GradingPeriodStatus,
          };
        })
      : displayTerm.periodControls
          .filter((p) => p.status !== 'hidden')
          .map((p) => ({
            periodKey: p.periodKey,
            status: (displayTerm.isActive ? p.status : 'locked') as GradingPeriodStatus,
          }))
    : [];

  return (
    <div className="stack">
      <section className="hero-banner bg-gradient-flow">
        <div className="hero-content">
          <div className="hero-eyebrow">
            <span>{schoolProfile.schoolName || 'ระบบส่งผลคะแนน'}</span>
            {displayTerm && (
              <span className="hero-term-pill">
                ภาคเรียน {displayTerm.displayLabel}
                {displayTerm.isActive ? ' (ปัจจุบัน)' : ''}
              </span>
            )}
          </div>
          <h1>ยินดีต้อนรับ, {account.fullName}</h1>
          <p className="hero-subtitle">
            สิทธิ์การใช้งานปัจจุบัน: {roleLabel} (@{account.username})
          </p>
        </div>
      </section>

      <section className="card">
        <div className="row-between">
          <div>
            <h2 className="section-title">
              {displayTerm && !displayTerm.isActive
                ? 'สถานะช่วงคะแนนภาคเรียนล่าสุด'
                : 'สถานะช่วงคะแนนภาคเรียนปัจจุบัน'}
            </h2>
            <p className="subtitle section-subtitle">
              {termsLoading
                ? 'กำลังโหลดข้อมูลภาคเรียน...'
                : displayTerm
                  ? `ภาคเรียน ${displayTerm.displayLabel}`
                  : 'ยังไม่ได้ตั้งค่าภาคเรียนในระบบ'}
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onNavigate('terms')}
            >
              จัดการช่วงคะแนน
            </button>
          )}
        </div>

        {!termsLoading && displayTerm && visiblePeriods.length > 0 ? (
          <div className="overview-period-grid">
            {visiblePeriods.map((period) => {
              const meta = STATUS_META[period.status];
              return (
                <div
                  key={period.periodKey}
                  className={`period-kpi-card period-kpi-${period.status}`}
                >
                  <div className="period-kpi-header">
                    <CalendarCheckIcon className="ui-icon-sm nav-icon-purple" />
                    <span className="period-kpi-label">
                      {GRADING_PERIOD_LABELS[period.periodKey]}
                    </span>
                  </div>
                  <span className={meta.className}>{meta.label}</span>
                </div>
              );
            })}
          </div>
        ) : !termsLoading ? (
          <p className="subtitle" style={{ marginBottom: 0 }}>
            {displayTerm
              ? 'ยังไม่มีช่วงคะแนนที่เปิดรับในขณะนี้'
              : isAdmin
                ? 'กรุณาสร้างภาคเรียนแรกในเมนู "ภาคเรียนและช่วงคะแนน"'
                : 'กรุณารอแอดมินเปิดภาคเรียนและช่วงคะแนน'}
          </p>
        ) : null}
      </section>

      <section className="card">
        <h2 className="section-title">ทางลัดการทำงาน</h2>
        <p className="subtitle section-subtitle">
          เลือกเมนูที่ต้องการเพื่อเข้าสู่หน้าการทำงานทันที
        </p>
        <div className="shortcut-grid">
          {shortcuts.map((item) => {
            const Icon = item.Icon;
            return (
              <button
                key={item.section}
                type="button"
                className="shortcut-card"
                onClick={() => onNavigate(item.section)}
              >
                <div className={`shortcut-icon ${item.accent}`}>
                  <Icon />
                </div>
                <div className="shortcut-body">
                  <div className="shortcut-title">{item.title}</div>
                  <p className="shortcut-desc">{item.description}</p>
                </div>
                <ArrowRightIcon className="ui-icon shortcut-arrow" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
