import { RefreshIcon } from './Icons.js';

interface LoadingCardProps {
  message?: string;
}

/** Inline purple-pink spinner card shown during cold data loads. */
export function LoadingCard({ message = 'กำลังโหลดข้อมูล...' }: LoadingCardProps) {
  return (
    <section className="card loading-card" role="status" aria-live="polite">
      <span className="spinner-ring" aria-hidden="true" />
      <span>{message}</span>
    </section>
  );
}

interface RefreshingPillProps {
  visible: boolean;
  label?: string;
}

/** Subtle non-blocking pill shown during Stale-While-Revalidate background updates. */
export function RefreshingPill({
  visible,
  label = 'กำลังอัปเดตข้อมูลล่าสุด...',
}: RefreshingPillProps) {
  if (!visible) {
    return null;
  }
  return (
    <span className="refreshing-pill" role="status" aria-live="polite">
      <span className="spinner-ring spinner-ring-sm" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

interface RefreshButtonProps {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}

/** Manual refresh trigger for fetching fresh data directly from GAS. */
export function RefreshButton({
  onClick,
  disabled = false,
  label = 'รีเฟรชข้อมูล',
}: RefreshButtonProps) {
  return (
    <button
      type="button"
      className="btn-secondary btn-compact"
      onClick={onClick}
      disabled={disabled}
    >
      <RefreshIcon className="ui-icon-sm" />
      <span>{label}</span>
    </button>
  );
}
