import Swal from 'sweetalert2';
import { getErrorMessage } from '../app/errors.js';

const PURPLE_PRIMARY = '#9333ea';
const NEUTRAL_CANCEL = '#64748b';

let activeLoadingId = 0;

export function showLoadingPopup(title = 'กำลังดำเนินการ...'): void {
  const loadingId = ++activeLoadingId;
  void Swal.fire({
    title,
    allowOutsideClick: false,
    allowEscapeKey: false,
    showConfirmButton: false,
    customClass: {
      popup: 'swal-purple-popup',
    },
    didOpen: (popup) => {
      if (loadingId !== activeLoadingId) {
        if (popup === Swal.getPopup() && Swal.isVisible()) {
          Swal.close();
        }
        return;
      }
      Swal.showLoading();
    },
  });
}

export function closePopup(): void {
  activeLoadingId += 1;
  Swal.close();
}

export async function withLoadingPopup<T>(
  title: string,
  task: () => Promise<T>,
): Promise<T> {
  showLoadingPopup(title);
  try {
    return await task();
  } finally {
    closePopup();
  }
}

export function showSuccessToast(title: string): void {
  activeLoadingId += 1;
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
  activeLoadingId += 1;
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
  activeLoadingId += 1;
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
