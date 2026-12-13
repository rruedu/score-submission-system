import {
  SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
  SIGNATURE_MAX_DATA_URL_LENGTH,
} from '@shared/index.js';

const WEBP_QUALITY_STEPS = [0.85, 0.7, 0.55] as const;

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
    reader.readAsText(file, 'utf-8');
  });
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function encodeCanvasUnderLimit(
  canvas: HTMLCanvasElement,
  maxLength: number,
  options: { allowJpeg: boolean; tooLargeMessage: string },
): string {
  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length < maxLength) {
    return pngUrl;
  }

  for (const quality of WEBP_QUALITY_STEPS) {
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (webpUrl.length < maxLength) {
      return webpUrl;
    }
  }

  if (options.allowJpeg) {
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.75);
    if (jpegUrl.length < maxLength) {
      return jpegUrl;
    }
  }

  throw new Error(options.tooLargeMessage);
}

interface ResizeImageOptions {
  maxWidth: number;
  maxHeight: number;
  maxLength: number;
  svgTooLargeMessage: string;
  imageLoadErrorMessage: string;
  canvasUnavailableMessage: string;
  tooLargeMessage: string;
}

async function resizeImageFileToDataUrl(
  file: File,
  options: ResizeImageOptions,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
  }

  if (file.type === 'image/svg+xml') {
    const svgText = await readFileAsText(file);
    const dataUrl = `data:image/svg+xml;base64,${encodeUtf8Base64(svgText)}`;
    if (dataUrl.length >= options.maxLength) {
      throw new Error(options.svgTooLargeMessage);
    }
    return dataUrl;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(options.imageLoadErrorMessage));
      image.src = objectUrl;
    });

    const scale = Math.min(
      1,
      options.maxWidth / Math.max(img.width, 1),
      options.maxHeight / Math.max(img.height, 1),
    );
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(options.canvasUnavailableMessage);
    }
    ctx.drawImage(img, 0, 0, width, height);

    return encodeCanvasUnderLimit(canvas, options.maxLength, {
      allowJpeg: true,
      tooLargeMessage: options.tooLargeMessage,
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function resizeLogoImageToDataUrl(
  file: File,
  maxDimension = 256,
): Promise<string> {
  return resizeImageFileToDataUrl(file, {
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    maxLength: SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
    svgTooLargeMessage: 'ไฟล์ SVG มีขนาดใหญ่เกินกำหนด กรุณาใช้ไฟล์ที่เล็กลง',
    imageLoadErrorMessage: 'ไม่สามารถอ่านรูปภาพได้',
    canvasUnavailableMessage: 'เบราว์เซอร์ไม่รองรับการย่อรูปภาพ',
    tooLargeMessage:
      'ขนาดรูปภาพหลังบีบอัดยังใหญ่เกินกำหนด กรุณาเลือกไฟล์ที่เล็กลง',
  });
}

export function exportCanvasToSignatureDataUrl(
  canvas: HTMLCanvasElement,
): string {
  return encodeCanvasUnderLimit(canvas, SIGNATURE_MAX_DATA_URL_LENGTH, {
    allowJpeg: false,
    tooLargeMessage:
      'ขนาดลายเซ็นใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาวาดให้กระชับขึ้น',
  });
}

export async function resizeSignatureImageToDataUrl(
  file: File,
  maxWidth = 360,
  maxHeight = 140,
): Promise<string> {
  return resizeImageFileToDataUrl(file, {
    maxWidth,
    maxHeight,
    maxLength: SIGNATURE_MAX_DATA_URL_LENGTH,
    svgTooLargeMessage:
      'ไฟล์ลายเซ็น SVG มีขนาดใหญ่เกินกำหนด กรุณาใช้ไฟล์ที่เล็กลง',
    imageLoadErrorMessage: 'ไม่สามารถอ่านไฟล์รูปลายเซ็นได้',
    canvasUnavailableMessage: 'เบราว์เซอร์ไม่รองรับการย่อรูปลายเซ็น',
    tooLargeMessage:
      'ขนาดไฟล์ลายเซ็นหลังบีบอัดยังใหญ่เกินกำหนด กรุณาใช้ไฟล์ที่เล็กลง',
  });
}
