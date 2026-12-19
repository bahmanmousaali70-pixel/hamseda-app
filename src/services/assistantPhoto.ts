import {useEffect, useState} from 'react';

/**
 * The assistant's custom face photo, chosen from the phone gallery.
 *
 * Privacy by design: the photo lives ONLY in this phone's localStorage
 * under its own key. It is never part of AppSettings, never synced to the
 * cloud space and never sent to the server. Deleting it (or picking one of
 * the ready-made faces) returns the assistant to the drawn character.
 */
export const ASSISTANT_PHOTO_KEY = 'refigho_assistant_photo_v1';
export const ASSISTANT_PHOTO_EVENT = 'refigho:assistant-photo';

/** Stored form is a small square JPEG data URL; cap it well below quota. */
export const ASSISTANT_PHOTO_MAX_CHARS = 700_000;
const PHOTO_SIZE = 512;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export function isValidAssistantPhotoDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 32 &&
    value.length <= ASSISTANT_PHOTO_MAX_CHARS &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}

export function getAssistantPhoto(): string | null {
  try {
    const raw = localStorage.getItem(ASSISTANT_PHOTO_KEY);
    return isValidAssistantPhotoDataUrl(raw) ? raw : null;
  } catch {
    return null;
  }
}

function notifyAssistantPhotoChanged(): void {
  try {
    window.dispatchEvent(new Event(ASSISTANT_PHOTO_EVENT));
  } catch {
    /* non-browser environment */
  }
}

export function setAssistantPhoto(dataUrl: string): boolean {
  if (!isValidAssistantPhotoDataUrl(dataUrl)) return false;
  try {
    localStorage.setItem(ASSISTANT_PHOTO_KEY, dataUrl);
  } catch {
    return false;
  }
  notifyAssistantPhotoChanged();
  return true;
}

export function removeAssistantPhoto(): void {
  try {
    localStorage.removeItem(ASSISTANT_PHOTO_KEY);
  } catch {
    /* ignore */
  }
  notifyAssistantPhotoChanged();
}

/** Live photo value for components; updates the moment settings change it. */
export function useAssistantPhoto(): string | null {
  const [photo, setPhoto] = useState<string | null>(() => getAssistantPhoto());
  useEffect(() => {
    const refresh = () => setPhoto(getAssistantPhoto());
    refresh();
    window.addEventListener(ASSISTANT_PHOTO_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(ASSISTANT_PHOTO_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return photo;
}

/** Center square crop of a source image, biased slightly upward for faces. */
export function squareCropRect(width: number, height: number): {sx: number; sy: number; side: number} {
  const side = Math.max(1, Math.min(width, height));
  const sx = Math.round((width - side) / 2);
  // Portraits: keep the face, not the belt — crop from the upper third.
  const sy = height > width ? Math.round((height - side) * 0.22) : Math.round((height - side) / 2);
  return {sx, sy, side};
}

async function decodeImage(file: File): Promise<{source: CanvasImageSource; width: number; height: number; close: () => void}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
      return {source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close()};
    } catch {
      /* fall through to the <img> decoder */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('decode failed'));
      img.src = url;
    });
    return {source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url)};
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Turn a gallery file into the small square JPEG kept on the phone.
 * Throws a Persian, user-readable Error when the file cannot be used.
 */
export async function fileToAssistantPhotoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('این فایل عکس نیست؛ یک عکس از گالری انتخاب کن.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('حجم این عکس خیلی زیاد است؛ یک عکس سبک‌تر انتخاب کن.');
  }
  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  try {
    decoded = await decodeImage(file);
  } catch {
    throw new Error('این عکس روی گوشی باز نشد؛ یک عکس دیگر (JPG یا PNG) انتخاب کن.');
  }
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('این عکس روی گوشی باز نشد؛ یک عکس دیگر (JPG یا PNG) انتخاب کن.');
    }
    const {sx, sy, side} = squareCropRect(decoded.width, decoded.height);
    for (const [size, quality] of [[PHOTO_SIZE, 0.86], [384, 0.8], [256, 0.74]] as const) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(decoded.source, sx, sy, side, side, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (isValidAssistantPhotoDataUrl(dataUrl)) return dataUrl;
    }
    throw new Error('عکس ذخیره نشد؛ یک عکس دیگر انتخاب کن.');
  } finally {
    decoded.close();
  }
}
