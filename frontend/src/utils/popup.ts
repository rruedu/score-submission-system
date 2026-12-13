import Swal from 'sweetalert2';
import { isSessionInvalidError } from '../api/sessionGuard.js';
import { getErrorMessage } from '../app/errors.js';

const PURPLE_PRIMARY = '#9333ea';
const NEUTRAL_CANCEL = '#64748b';

let activePopupId = 0;

export function showLoading(title = 'กำลังดำเนินการ...'): void {
  const popupId = ++activePopupId;
  void Swal.fire({
    title,
    allowOutsideClick: false,
    allowEscapeKey: false,
    showConfirmButton: false,
    returnFocus: false,
    customClass: {
      popup: 'swal-purple-popup',
    },
    didOpen: (popup) => {
      if (popupId !== activePopupId) {
        if (popup === Swal.getPopup() && Swal.isVisible()) {
          Swal.close();
        }
        return;
      }
      Swal.showLoading();
    },
  });
}

export function closeLoading(): void {
  activePopupId += 1;
  Swal.close();
}

export async function withLoadingPopup<T>(
  title: string,
  task: () => Promise<T>,
): Promise<T> {
  showLoading(title);
  try {
    return await task();
  } finally {
    closeLoading();
  }
}

/** Shows blocking SweetAlert2 loading popup only on cold loads or explicit manual refresh. */
export async function withColdLoadingPopup<T>(
  shouldShowPopup: boolean,
  title: string,
  task: () => Promise<T>,
): Promise<T> {
  if (!shouldShowPopup) {
    return task();
  }
  return withLoadingPopup(title, task);
}

export function showSuccessToast(title: string): void {
  activePopupId += 1;
  void Swal.fire({
    toast: true,
    position: 'top-end',
    icon: 'success',
    title,
    showConfirmButton: false,
    timer: 2500,
    timerProgressBar: true,
    customClass: {
      popup: 'swal-purple-toast',
    },
  });
}

export async function showErrorModal(
  message: string,
  title = 'เกิดข้อผิดพลาด',
): Promise<void> {
  activePopupId += 1;
  await Swal.fire({
    icon: 'error',
    title,
    text: message,
    confirmButtonText: 'ตกลง',
    confirmButtonColor: PURPLE_PRIMARY,
    returnFocus: false,
    customClass: {
      popup: 'swal-purple-popup',
    },
  });
}

export async function confirmDialog(
  title: string,
  text?: string,
  confirmButtonText = 'ยืนยัน',
): Promise<boolean> {
  activePopupId += 1;
  const result = await Swal.fire({
    icon: 'question',
    title,
    text,
    showCancelButton: true,
    confirmButtonText,
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: PURPLE_PRIMARY,
    cancelButtonColor: NEUTRAL_CANCEL,
    returnFocus: false,
    customClass: {
      popup: 'swal-purple-popup',
    },
  });
  return result.isConfirmed;
}

export async function runWithPopup<T>(options: {
  loadingTitle: string;
  successTitle?: string;
  errorFallback: string;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
  task: () => Promise<T>;
}): Promise<T | undefined> {
  try {
    const result = await withLoadingPopup(options.loadingTitle, options.task);
    if (options.successTitle) {
      options.onSuccess?.(options.successTitle);
      showSuccessToast(options.successTitle);
    }
    return result;
  } catch (error) {
    const message = getErrorMessage(error, options.errorFallback);
    options.onError?.(message);
    if (!isSessionInvalidError(error)) {
      await showErrorModal(message);
    }
    return undefined;
  }
}
