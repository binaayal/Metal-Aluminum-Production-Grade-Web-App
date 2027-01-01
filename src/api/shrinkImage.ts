// Receipt photos are made smaller in the browser before upload: a phone photo of 2–5 MB
// becomes a JPEG of about 200–400 KB whose longest side is 1600 px, still easy to read.
// This keeps the database (and its backups, which hold every receipt) about 10× smaller,
// and photos over the server's 5 MB limit can be uploaded at all. PDFs are not changed.

export const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.82;
const SMALL_ENOUGH = 400 * 1024; // already-small photos are sent as they are

/** Size that fits within maxSide × maxSide, keeping the proportions and never enlarging. */
export function fitWithin(width: number, height: number, maxSide = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const isPhoto = (file: File) => /^image\/(jpeg|png|webp)$/.test(file.type);

/**
 * The file to upload: a smaller JPEG for large or oversized photos, else the file itself.
 * If the browser can't read the image, the original goes up and the server decides.
 */
export async function shrinkForUpload(file: File): Promise<File> {
  if (!isPhoto(file) || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); // phones store rotation separately
  } catch {
    return file;
  }
  try {
    const target = fitWithin(bitmap.width, bitmap.height);
    const resized = target.width !== bitmap.width || target.height !== bitmap.height;
    if (!resized && file.size <= SMALL_ENOUGH) return file;

    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff'; // transparent screenshots get a white page, not black
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, target.width, target.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob || (!resized && blob.size >= file.size)) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'receipt'}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}
