import { SCHEMA_LIMITS } from '../types/menu';

/**
 * Compresses and resizes an uploaded image file into a crisp WebP (with JPEG fallback)
 * without upscaling above its native resolution, guaranteed to stay compact (<= 140KB).
 */
export async function compressImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, or WebP).');
  }

  const imageBitmapUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image.'));
    el.src = imageBitmapUrl;
  });

  const maxDimensions = [1024, 768, 600, 480];
  const qualities = [0.84, 0.8, 0.72, 0.6];
  const maxSafeLength = SCHEMA_LIMITS.IMAGE_URL_MAX - 8000;

  for (let i = 0; i < maxDimensions.length; i++) {
    const maxDim = maxDimensions[i];
    // Never upscale above native dimensions
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable.');
    }

    ctx.fillStyle = '#EAE4DA';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP for smaller size & higher clarity; fall back to JPEG if unsupported
    let dataUrl = canvas.toDataURL('image/webp', qualities[i]);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', qualities[i]);
    }
    if (dataUrl.length <= maxSafeLength) {
      return dataUrl;
    }
  }

  throw new Error('Image is too large even after compression. Please choose a smaller photo.');
}
