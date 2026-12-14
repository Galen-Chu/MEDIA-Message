import { describe, expect, it } from 'vitest';
import { PHOTO_MAX_BYTES } from '../services/facebook/graph';
import {
  COMPRESSION_STEPS,
  compressedFileName,
  compressPhotoToLimit,
  computeResizeDimensions,
  isGifFile,
  isOversizedPhoto,
  needsPhotoCompression,
} from './imageCompress';

describe('圖片超限與可壓縮判定', () => {
  it('超過 4MB 的非 GIF 圖片需要壓縮', () => {
    expect(needsPhotoCompression({ name: 'big.png', type: 'image/png', size: PHOTO_MAX_BYTES + 1 })).toBe(true);
    expect(needsPhotoCompression({ name: 'big.jpg', type: 'image/jpeg', size: PHOTO_MAX_BYTES + 500 })).toBe(true);
  });

  it('4MB 以內或影片不需要壓縮', () => {
    expect(needsPhotoCompression({ name: 'ok.jpg', type: 'image/jpeg', size: PHOTO_MAX_BYTES })).toBe(false);
    expect(needsPhotoCompression({ name: 'clip.mp4', type: 'video/mp4', size: PHOTO_MAX_BYTES * 5 })).toBe(false);
  });

  it('超過 4MB 的 GIF 標為超限但不可自動壓縮(避免破壞動畫)', () => {
    const gif = { name: 'anim.gif', type: 'image/gif', size: PHOTO_MAX_BYTES + 10 };
    expect(isGifFile(gif)).toBe(true);
    expect(isOversizedPhoto(gif)).toBe(true);
    expect(needsPhotoCompression(gif)).toBe(false);
  });
});

describe('computeResizeDimensions', () => {
  it('長邊小於等於 maxEdge 時維持原尺寸不放大', () => {
    expect(computeResizeDimensions(1200, 800, 2560)).toEqual({ width: 1200, height: 800 });
    expect(computeResizeDimensions(2560, 1440, 2560)).toEqual({ width: 2560, height: 1440 });
  });

  it('橫向與直向大圖等比縮放至 maxEdge', () => {
    expect(computeResizeDimensions(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(computeResizeDimensions(3000, 6000, 1500)).toEqual({ width: 750, height: 1500 });
  });
});

describe('compressedFileName', () => {
  it('副檔名統一轉為 .jpg', () => {
    expect(compressedFileName('vacation.png')).toBe('vacation.jpg');
    expect(compressedFileName('my.photo.webp')).toBe('my.photo.jpg');
    expect(compressedFileName('untitled')).toBe('untitled.jpg');
    expect(compressedFileName('   ')).toBe('photo.jpg');
  });
});

describe('compressPhotoToLimit 漸進階梯', () => {
  it('遇到未超限或 GIF 直接誠實回傳對應 reason', async () => {
    const small = new File([new Uint8Array(100)], 'small.jpg', { type: 'image/jpeg' });
    expect(await compressPhotoToLimit(small, { maxBytes: 1000 })).toEqual({
      ok: false,
      reason: 'not_needed',
      originalBytes: 100,
    });

    const bigGif = new File([new Uint8Array(2000)], 'a.gif', { type: 'image/gif' });
    expect(await compressPhotoToLimit(bigGif, { maxBytes: 1000 })).toEqual({
      ok: false,
      reason: 'gif_unsupported',
      originalBytes: 2000,
    });
  });

  it('逐步嘗試壓縮階梯,達標即停並回傳 JPEG File', async () => {
    const big = new File([new Uint8Array(5000)], 'shot.png', { type: 'image/png' });
    const tried: number[] = [];
    const res = await compressPhotoToLimit(big, {
      maxBytes: 1000,
      encodeStep: async (_file, step) => {
        tried.push(step.quality);
        // 第一階仍超過上限(1500 > 1000),第二階達標(800 <= 1000)
        const size = tried.length === 1 ? 1500 : 800;
        return { blob: new Blob([new Uint8Array(size)], { type: 'image/jpeg' }), width: 2048, height: 1536 };
      },
    });

    expect(tried).toEqual([COMPRESSION_STEPS[0]!.quality, COMPRESSION_STEPS[1]!.quality]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.file.name).toBe('shot.jpg');
      expect(res.file.type).toBe('image/jpeg');
      expect(res.compressedBytes).toBe(800);
      expect(res.originalBytes).toBe(5000);
      expect(res.width).toBe(2048);
      expect(res.height).toBe(1536);
    }
  });

  it('所有階梯皆無法壓至上限內時回傳 still_too_large', async () => {
    const big = new File([new Uint8Array(5000)], 'huge.png', { type: 'image/png' });
    const res = await compressPhotoToLimit(big, {
      maxBytes: 1000,
      encodeStep: async () => ({
        blob: new Blob([new Uint8Array(2000)], { type: 'image/jpeg' }),
        width: 1280,
        height: 960,
      }),
    });
    expect(res).toEqual({ ok: false, reason: 'still_too_large', originalBytes: 5000 });
  });
});
