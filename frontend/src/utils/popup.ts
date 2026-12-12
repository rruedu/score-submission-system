import Swal from 'sweetalert2';
import { getErrorMessage } from '../app/errors.js';

const PURPLE_PRIMARY = '#7c3aed';
const NEUTRAL_CANCEL = '#64748b';

let activePopupId = 0;

export function showLoading(title = 'กำลังดำเนินการ...'): void {
  const popupId = ++activePopupId;
  void Swal.fire({
    title,
    allowOutsideClick: false,
    allowEscapeKey: false,
    showConfirmButton: false,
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
    await showErrorModal(message);
    return undefined;
  }
}
