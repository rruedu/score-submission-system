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
  StudentsIcon,
  UsersGearIcon,
} from './Icons.js';
import { useAcademicTerms } from './useAcademicTerms.js';

interface HomeOverviewViewProps {
  api: ApiClient;
  token: string;
  account: AuthenticatedAccount;
  schoolProfile: SchoolProfile;
  onNavigate: (section: string) => void;
}

const STATUS_META: Record<
  GradingPeriodStatus,
  { label: string; className: string }
> = {
  open: { label: 'เปิดให้กรอก', className: 'badge badge-open' },
  locked: { label: 'ล็อกแล้ว', className: 'badge badge-warn' },
  hidden: { label: 'ยังไม่เปิด', className: 'badge badge-muted' },
};

const ADMIN_SHORTCUTS = [
  {
    section: 'terms',
    title: 'เปิด–ปิดช่วงคะแนนและภาคเรียน',
    description: 'สร้างภาคเรียนและกำหนดสถานะเปิดกรอกหรือล็อกคะแนนทั้ง 4 ช่วง',
    accent: 'shortcut-icon-purple',
    Icon: CalendarCheckIcon,
  },
  {
    section: 'students',
    title: 'อัปเดตทะเบียนนักเรียนกลาง',
    description: 'นำเข้าข้อมูลนักเรียนรายห้องจาก Excel/CSV หรือแก้ไขสถานะนักเรียน',
    accent: 'shortcut-icon-pink',
    Icon: StudentsIcon,
  },
  {
    section: 'dashboard',
    title: 'ติดตามความคืบหน้าและส่งออก',
    description: 'ดูสถานะส่งคะแนนทุกวิชา ปลดล็อกเฉพาะรายวิชา และส่งออกไฟล์สรุป',
    accent: 'shortcut-icon-emerald',
    Icon: ChartPieIcon,
  },
  {
    section: 'teachers',
    title: 'จัดการบัญชีผู้สอน',
    description: 'สร้างบัญชีครู นำเข้าชุดรายชื่อผู้สอน และรีเซ็ตรหัสผ่าน',
    accent: 'shortcut-icon-indigo',
    Icon: UsersGearIcon,
  },
  {
    section: 'school',
    title: 'กำหนดโลโก้และชื่อโรงเรียน',
    description: 'อัปโหลดตราโรงเรียนสำหรับแสดงบนหัวเว็บและหัวรายงานสั่งพิมพ์',
    accent: 'shortcut-icon-amber',
    Icon: BuildingSchoolIcon,
  },
] as const;

const TEACHER_SHORTCUTS = [
  {
    section: 'assignments',
    title: 'ตั้งค่ารายวิชาและคะแนนเต็ม',
    description: 'เลือกระดับชั้น/ห้องเรียน กำหนดรหัสวิชา และตั้งสัดส่วนคะแนน 4 ช่วงรวม 100',
    accent: 'shortcut-icon-purple',
    Icon: BookOpenIcon,
  },
  {
    section: 'scores',
    title: 'เข้าสู่ตารางกรอกและนำเข้าคะแนน',
    description: 'กรอกคะแนนแบบตารางออนไลน์ ดาวน์โหลดฟอร์ม หรืออัปโหลดไฟล์ตรวจสอบอัตโนมัติ',
    accent: 'shortcut-icon-pink',
    Icon: GridEditIcon,
  },
  {
    section: 'reports',
    title: 'ออกรายงานคะแนนและใบแจ้งผล',
    description: 'ดูพรีวิวกระดาษ A4 และสั่งพิมพ์สรุปทั้งห้องหรือใบแจ้งคะแนนรายบุคคล',
    accent: 'shortcut-icon-emerald',
    Icon: PrinterIcon,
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
  const activeTerm = terms.find((t) => t.isActive) ?? terms[0] ?? null;
  const roleLabel = account.role === 'admin' ? 'แอดมิน' : 'ครู';
  const shortcuts = account.role === 'admin' ? ADMIN_SHORTCUTS : TEACHER_SHORTCUTS;

  const visiblePeriods = activeTerm
    ? account.role === 'admin'
      ? GRADING_PERIOD_ORDER.map((periodKey) => {
          const found = activeTerm.periodControls.find(
            (p) => p.periodKey === periodKey,
          );
          return {
            periodKey,
            status: (found?.status ?? 'hidden') as GradingPeriodStatus,
          };
        })
      : activeTerm.periodControls
          .filter((p) => p.status !== 'hidden')
          .map((p) => ({
            periodKey: p.periodKey,
            status: (activeTerm.isActive ? p.status : 'locked') as GradingPeriodStatus,
          }))
    : [];

  return (
    <div className="stack">
      <section className="hero-banner bg-gradient-flow">
        <div className="hero-content">
          <div className="hero-eyebrow">
            <span>{schoolProfile.schoolName || 'ระบบส่งผลคะแนนวิชาการ'}</span>
            {activeTerm && (
              <span className="hero-term-pill">
                ภาคเรียน {activeTerm.displayLabel}
                {activeTerm.isActive ? ' (ปัจจุบัน)' : ''}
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
            <h2 className="section-title">สถานะช่วงคะแนนภาคเรียนปัจจุบัน</h2>
            <p className="subtitle section-subtitle">
              {termsLoading
                ? 'กำลังโหลดข้อมูลภาคเรียน...'
                : activeTerm
                  ? `ภาคเรียน ${activeTerm.displayLabel}`
                  : 'ยังไม่ได้ตั้งค่าภาคเรียนในระบบ'}
            </p>
          </div>
          {account.role === 'admin' && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onNavigate('terms')}
            >
              จัดการช่วงคะแนน
            </button>
          )}
        </div>

        {!termsLoading && activeTerm && visiblePeriods.length > 0 ? (
          <div className="overview-period-grid">
            {visiblePeriods.map((period) => {
              const meta = STATUS_META[period.status];
              return (
                <div
                  key={period.periodKey}
                  className={`period-kpi-card period-kpi-${period.status}`}
                >
                  <div className="period-kpi-label">
                    {GRADING_PERIOD_LABELS[period.periodKey]}
                  </div>
                  <span className={meta.className}>{meta.label}</span>
                </div>
              );
            })}
          </div>
        ) : !termsLoading ? (
          <p className="subtitle" style={{ marginBottom: 0 }}>
            {activeTerm
              ? 'ยังไม่มีช่วงคะแนนที่เปิดให้กรอกในขณะนี้'
              : account.role === 'admin'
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
