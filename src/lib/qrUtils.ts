import QRCode from 'qrcode';
import jsQR from 'jsqr';

export async function generateQrDataUrl(payload: string): Promise<string> {
  if (!payload || !payload.trim()) return '';
  try {
    return await QRCode.toDataURL(payload.trim(), {
      width: 300,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });
  } catch {
    return '';
  }
}

export function decodeQrFromImageData(imageData: ImageData): string | null {
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data?.trim() || null;
}

export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image'));
    el.src = dataUrl;
  });

  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || 300) * scale));
  const height = Math.max(1, Math.round((img.height || 300) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const decoded = decodeQrFromImageData(imageData);
  if (decoded) return decoded;

  // Retry 2x upscaled for smaller QR regions in ID card screenshots
  if (img.width > 0 && img.width < 1600) {
    const canvas2 = document.createElement('canvas');
    canvas2.width = img.width * 2;
    canvas2.height = img.height * 2;
    const ctx2 = canvas2.getContext('2d', { willReadFrequently: true });
    if (ctx2) {
      ctx2.imageSmoothingEnabled = false;
      ctx2.drawImage(img, 0, 0, canvas2.width, canvas2.height);
      const data2 = ctx2.getImageData(0, 0, canvas2.width, canvas2.height);
      const decoded2 = decodeQrFromImageData(data2);
      if (decoded2) return decoded2;
    }
  }

  return null;
}
