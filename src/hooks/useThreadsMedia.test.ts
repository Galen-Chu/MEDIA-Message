import { describe, expect, it } from 'vitest';
import { validateThreadsMedia } from './useThreadsMedia';

describe('validateThreadsMedia(JPEG/PNG ≤8MB, MP4/MOV ≤50MB)', () => {
  it('接受 JPEG/PNG 與 MP4/MOV', () => {
    expect(validateThreadsMedia({ name: 'a.jpg', type: 'image/jpeg', size: 1000 })).toEqual({
      ok: true,
      mediaType: 'IMAGE',
    });
    expect(validateThreadsMedia({ name: 'b.png', type: 'image/png', size: 1000 })).toEqual({
      ok: true,
      mediaType: 'IMAGE',
    });
    expect(validateThreadsMedia({ name: 'c.mp4', type: 'video/mp4', size: 5_000_000 })).toEqual({
      ok: true,
      mediaType: 'VIDEO',
    });
    expect(validateThreadsMedia({ name: 'd.mov', type: '', size: 2_000_000 })).toEqual({
      ok: true,
      mediaType: 'VIDEO',
    });
  });

  it('拒絕 GIF/WebM/音檔與超量檔案', () => {
    expect(validateThreadsMedia({ name: 'a.gif', type: 'image/gif', size: 1000 }).ok).toBe(false);
    expect(validateThreadsMedia({ name: 'b.webm', type: 'video/webm', size: 1000 }).ok).toBe(false);
    expect(validateThreadsMedia({ name: 'c.jpg', type: 'image/jpeg', size: 9 * 1024 * 1024 }).ok).toBe(false);
    expect(validateThreadsMedia({ name: 'd.mp4', type: 'video/mp4', size: 51 * 1024 * 1024 }).ok).toBe(false);
  });
});
