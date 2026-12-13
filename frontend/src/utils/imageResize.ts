import {
  SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
  SIGNATURE_MAX_DATA_URL_LENGTH,
} from '@shared/index.js';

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

export async function resizeLogoImageToDataUrl(
  file: File,
  maxDimension = 256,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
  }

  if (file.type === 'image/svg+xml') {
    const svgText = await readFileAsText(file);
    const dataUrl = `data:image/svg+xml;base64,${encodeUtf8Base64(svgText)}`;
    if (dataUrl.length > SCHOOL_LOGO_MAX_DATA_URL_LENGTH) {
      throw new Error('ไฟล์ SVG มีขนาดใหญ่เกินกำหนด กรุณาใช้ไฟล์ที่เล็กลง');
    }
    return dataUrl;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('ไม่สามารถอ่านรูปภาพได้'));
      image.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('เบราว์เซอร์ไม่รองรับการย่อรูปภาพ');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= SCHOOL_LOGO_MAX_DATA_URL_LENGTH) {
      return pngUrl;
    }

    for (const quality of [0.85, 0.7, 0.55]) {
      const webpUrl = canvas.toDataURL('image/webp', quality);
      if (webpUrl.length <= SCHOOL_LOGO_MAX_DATA_URL_LENGTH) {
        return webpUrl;
      }
    }

    const jpegUrl = canvas.toDataURL('image/jpeg', 0.75);
    if (jpegUrl.length <= SCHOOL_LOGO_MAX_DATA_URL_LENGTH) {
      return jpegUrl;
    }

    throw new Error('ขนาดรูปภาพหลังบีบอัดยังใหญ่เกินกำหนด กรุณาเลือกไฟล์ที่เล็กลง');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function exportCanvasToSignatureDataUrl(
  canvas: HTMLCanvasElement,
): string {
  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length < SIGNATURE_MAX_DATA_URL_LENGTH) {
    return pngUrl;
  }
  for (const quality of [0.85, 0.7, 0.55]) {
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (webpUrl.length < SIGNATURE_MAX_DATA_URL_LENGTH) {
      return webpUrl;
    }
  }
  throw new Error('ขนาดลายเซ็นใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาวาดให้กระชับขึ้น');
}

export async function resizeSignatureImageToDataUrl(
  file: File,
  maxWidth = 360,
  maxHeight = 140,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
  }

  if (file.type === 'image/svg+xml') {
    const svgText = await readFileAsText(file);
    const dataUrl = `data:image/svg+xml;base64,${encodeUtf8Base64(svgText)}`;
    if (dataUrl.length >= SIGNATURE_MAX_DATA_URL_LENGTH) {
      throw new Error('ไฟล์ลายเซ็น SVG มีขนาดใหญ่เกินกำหนด กรุณาใช้ไฟล์ที่เล็กลง');
    }
    return dataUrl;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปลายเซ็นได้'));
      image.src = objectUrl;
    });

    const scale = Math.min(
      1,
      maxWidth / Math.max(img.width, 1),
      maxHeight / Math.max(img.height, 1),
    );
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('เบราว์เซอร์ไม่รองรับการย่อรูปลายเซ็น');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length < SIGNATURE_MAX_DATA_URL_LENGTH) {
      return pngUrl;
    }

    for (const quality of [0.85, 0.7, 0.55]) {
      const webpUrl = canvas.toDataURL('image/webp', quality);
      if (webpUrl.length < SIGNATURE_MAX_DATA_URL_LENGTH) {
        return webpUrl;
      }
    }

    const jpegUrl = canvas.toDataURL('image/jpeg', 0.75);
    if (jpegUrl.length < SIGNATURE_MAX_DATA_URL_LENGTH) {
      return jpegUrl;
    }

    throw new Error('ขนาดไฟล์ลายเซ็นหลังบีบอัดยังใหญ่เกินกำหนด กรุณาใช้ไฟล์ที่เล็กลง');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
