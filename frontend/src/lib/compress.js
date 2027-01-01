import { IMAGE_JPEG_QUALITY, IMAGE_MAX_DIMENSION } from '../config.js';

// Smart mode: sirf JPEG/WebP images ko chhota karta hai. Videos browser mein compress nahi ho sakti,
// isliye woh original hi jaati hain (UI mein yeh note dikhaya jata hai).
// Lossless mode: file jaisi hai waisi bheji jati hai.
export async function prepareFile(file, relPath, quality) {
  const base = {
    name: file.name,
    relPath,
    type: file.type || 'application/octet-stream',
    blob: file,
    size: file.size,
    originalSize: file.size,
    compressed: false,
  };

  if (quality !== 'smart' || !/^image\/(jpeg|webp)$/.test(file.type)) return base;

  try {
    const out = await downscaleToJpeg(file);
    if (!out || out.size >= file.size) return base;
    const newName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return {
      ...base,
      name: newName,
      relPath: relPath.replace(/[^/]+$/, newName),
      type: 'image/jpeg',
      blob: out,
      size: out.size,
      compressed: true,
    };
  } catch {
    return base;
  }
}

async function downscaleToJpeg(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, IMAGE_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      return await canvas.convertToBlob({ type: 'image/jpeg', quality: IMAGE_JPEG_QUALITY });
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))),
        'image/jpeg',
        IMAGE_JPEG_QUALITY,
      );
    });
  } finally {
    bitmap.close();
  }
}
