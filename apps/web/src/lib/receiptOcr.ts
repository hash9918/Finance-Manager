import { parseReceiptText, type ParsedReceipt } from '@finmanager/shared';

const MAX_DIMENSION = 1400;

async function preprocessImageToGrayscaleBlob(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not initialize 2D canvas context');
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // Convert to grayscale and boost contrast slightly for crisp OCR
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const contrasted = Math.min(255, Math.max(0, (lum - 128) * 1.25 + 128));
    data[i] = contrasted;
    data[i + 1] = contrasted;
    data[i + 2] = contrasted;
  }

  ctx.putImageData(imgData, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode preprocessed image'));
      },
      'image/png',
    );
  });
}

export async function scanReceiptImage(file: File): Promise<ParsedReceipt & { rawText: string }> {
  const processedBlob = await preprocessImageToGrayscaleBlob(file);
  const { createWorker } = await import('tesseract.js');

  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(processedBlob);
    const parsed = parseReceiptText(data.text);
    return {
      ...parsed,
      rawText: data.text,
    };
  } finally {
    await worker.terminate();
  }
}
