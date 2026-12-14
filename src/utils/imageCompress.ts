/**
 * 瀏覽器端圖片壓縮工具(超過 FB Page Photos 4MB 上限時使用)。
 * 紅線:全程在瀏覽器記憶體(Canvas)完成,不經後端、不落地儲存。
 * - GIF 刻意不自動壓縮:Canvas 會破壞動態 GIF 影格,改由 UI 誠實提示。
 * - 透明 PNG/WebP 轉 JPEG 時先鋪白底,避免透明區域變全黑。
 */
import { PHOTO_MAX_BYTES } from '../services/facebook/graph';
import { detectMediaKind } from './mediaKind';

export interface CompressionStep {
  maxEdge: number;
  quality: number;
}

/** 漸進式壓縮階梯:優先維持高解析度與畫質,仍超過上限才逐步降尺寸與品質。 */
export const COMPRESSION_STEPS: readonly CompressionStep[] = [
  { maxEdge: 2560, quality: 0.88 },
  { maxEdge: 2560, quality: 0.78 },
  { maxEdge: 2048, quality: 0.72 },
  { maxEdge: 1600, quality: 0.65 },
  { maxEdge: 1280, quality: 0.58 },
];

export type CompressPhotoResult =
  | {
      ok: true;
      file: File;
      originalBytes: number;
      compressedBytes: number;
      width: number;
      height: number;
    }
  | {
      ok: false;
      reason: 'not_needed' | 'gif_unsupported' | 'still_too_large' | 'unsupported' | 'failed';
      originalBytes: number;
    };

/** 是否為動態風險較高的 GIF(Canvas 重編碼會失去動圖影格)。 */
export function isGifFile(file: { type: string; name: string }): boolean {
  if (file.type.trim().toLowerCase() === 'image/gif') return true;
  return file.name.trim().toLowerCase().endsWith('.gif');
}

/** 圖片是否超過上限(含 GIF,供 UI 決定要不要顯示超限警示)。 */
export function isOversizedPhoto(
  file: { type: string; name: string; size: number },
  maxBytes: number = PHOTO_MAX_BYTES,
): boolean {
  return detectMediaKind(file.type, file.name) === 'image' && file.size > maxBytes;
}

/** 是否適用一鍵瀏覽器壓縮:圖片、超過上限、且非 GIF。 */
export function needsPhotoCompression(
  file: { type: string; name: string; size: number },
  maxBytes: number = PHOTO_MAX_BYTES,
): boolean {
  return isOversizedPhoto(file, maxBytes) && !isGifFile(file);
}

/** 依最長邊等比縮放尺寸(絕不放大;非法尺寸安全退回 1x1)。 */
export function computeResizeDimensions(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge || maxEdge <= 0) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** 壓縮後轉 JPEG 的檔名(統一換 .jpg 副檔名,確保 FB 格式檢查一致)。 */
export function compressedFileName(originalName: string): string {
  const trimmed = originalName.trim() || 'photo';
  const dot = trimmed.lastIndexOf('.');
  const stem = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  return `${stem}.jpg`;
}

export interface CompressPhotoDeps {
  maxBytes?: number;
  steps?: readonly CompressionStep[];
  /** 可注入測試用編碼器:輸入步驟,回傳目標尺寸與壓縮後 Blob。 */
  encodeStep?: (
    file: File,
    step: CompressionStep,
  ) => Promise<{ blob: Blob; width: number; height: number } | null>;
}

async function decodeImage(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file);
    return {
      source: bmp,
      width: bmp.width,
      height: bmp.height,
      cleanup: () => bmp.close(),
    };
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    throw new Error('image decode unavailable');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image load failed'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

/**
 * 將超過上限的圖片在瀏覽器記憶體內漸進壓縮為 JPEG(≤ maxBytes)。
 * 絕不靜默拋出未處理錯誤:回傳結構化 CompressPhotoResult 供 UI 誠實顯示。
 */
export async function compressPhotoToLimit(
  file: File,
  deps: CompressPhotoDeps = {},
): Promise<CompressPhotoResult> {
  const maxBytes = deps.maxBytes ?? PHOTO_MAX_BYTES;
  const steps = deps.steps ?? COMPRESSION_STEPS;

  if (!isOversizedPhoto(file, maxBytes)) {
    return { ok: false, reason: 'not_needed', originalBytes: file.size };
  }
  if (isGifFile(file)) {
    return { ok: false, reason: 'gif_unsupported', originalBytes: file.size };
  }

  // 測試注入路徑(node 環境可直接測漸進階梯與超限回傳)
  if (deps.encodeStep) {
    try {
      for (const step of steps) {
        const encoded = await deps.encodeStep(file, step);
        if (!encoded) continue;
        if (encoded.blob.size <= maxBytes) {
          const out = new File([encoded.blob], compressedFileName(file.name), {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          return {
            ok: true,
            file: out,
            originalBytes: file.size,
            compressedBytes: out.size,
            width: encoded.width,
            height: encoded.height,
          };
        }
      }
      return { ok: false, reason: 'still_too_large', originalBytes: file.size };
    } catch {
      return { ok: false, reason: 'failed', originalBytes: file.size };
    }
  }

  if (typeof document === 'undefined') {
    return { ok: false, reason: 'unsupported', originalBytes: file.size };
  }

  let decoded: Awaited<ReturnType<typeof decodeImage>> | null = null;
  try {
    decoded = await decodeImage(file);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, reason: 'unsupported', originalBytes: file.size };
    }

    for (const step of steps) {
      const dims = computeResizeDimensions(decoded.width, decoded.height, step.maxEdge);
      canvas.width = dims.width;
      canvas.height = dims.height;
      // 透明 PNG/WebP 轉 JPEG 先鋪白底,避免透明區變黑
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dims.width, dims.height);
      ctx.drawImage(decoded.source, 0, 0, dims.width, dims.height);

      const blob = await canvasToJpegBlob(canvas, step.quality);
      if (blob && blob.size <= maxBytes) {
        const out = new File([blob], compressedFileName(file.name), {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
        return {
          ok: true,
          file: out,
          originalBytes: file.size,
          compressedBytes: out.size,
          width: dims.width,
          height: dims.height,
        };
      }
    }
    return { ok: false, reason: 'still_too_large', originalBytes: file.size };
  } catch {
    return { ok: false, reason: 'failed', originalBytes: file.size };
  } finally {
    decoded?.cleanup();
  }
}
