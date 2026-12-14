import { describe, expect, it } from 'vitest';
import { FB_GRAPH_BASE } from '../facebook/config';
import {
  createIgContainer,
  getIgContainerStatus,
  IG_IMAGE_MAX_BYTES,
  publishIgContainer,
  validateIgMedia,
  waitForContainerReady,
} from './graph';

function recorder(raw: string, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return new Response(raw, { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, fetcher };
}

describe('validateIgMedia(JPEG 單圖 / MP4+MOV Reels)', () => {
  it('接受 JPEG ≤8MB 與 MP4/MOV ≤50MB;拒絕 PNG 與超量圖片', () => {
    expect(validateIgMedia({ name: 'a.jpg', type: 'image/jpeg', size: 1024 })).toEqual({
      ok: true,
      mediaType: 'IMAGE',
    });
    expect(validateIgMedia({ name: 'reel.mp4', type: 'video/mp4', size: 2_000_000 })).toEqual({
      ok: true,
      mediaType: 'REELS',
    });
    expect(validateIgMedia({ name: 'clip.mov', type: '', size: 1_000_000 })).toEqual({
      ok: true,
      mediaType: 'REELS',
    });
    expect(validateIgMedia({ name: 'a.png', type: 'image/png', size: 1024 }).ok).toBe(false);
    expect(validateIgMedia({ name: 'huge.jpg', type: 'image/jpeg', size: IG_IMAGE_MAX_BYTES + 1 }).ok).toBe(false);
  });
});

describe('Instagram Graph API 容器發佈(請求形狀與 >2^53 ID 精度)', () => {
  it('createIgContainer(IMAGE) 送出 image_url + caption + access_token 並保留 >2^53 ID', async () => {
    const { calls, fetcher } = recorder('{"id":178900000000000007}');
    const res = await createIgContainer(
      {
        igUserId: '17841400000000001',
        pageToken: 'PAGE_T',
        mediaType: 'IMAGE',
        mediaUrl: 'https://w.example/m/tmp/1760000000000-u.jpg',
        caption: 'IG 貼文說明',
      },
      fetcher,
    );
    expect(res.containerId).toBe('178900000000000007');
    expect(calls[0]!.url).toBe(`${FB_GRAPH_BASE}/17841400000000001/media`);
    expect(calls[0]!.init?.method).toBe('POST');
    const body = new URLSearchParams(calls[0]!.init?.body as string);
    expect(body.get('image_url')).toBe('https://w.example/m/tmp/1760000000000-u.jpg');
    expect(body.get('media_type')).toBeNull();
    expect(body.get('caption')).toBe('IG 貼文說明');
    expect(body.get('access_token')).toBe('PAGE_T');
  });

  it('createIgContainer(REELS) 送出 media_type=REELS + video_url', async () => {
    const { calls, fetcher } = recorder('{"id":"178900000000000009"}');
    const res = await createIgContainer(
      {
        igUserId: '17841400000000001',
        pageToken: 'PAGE_T',
        mediaType: 'REELS',
        mediaUrl: 'https://w.example/m/tmp/1760000000000-u.mp4',
      },
      fetcher,
    );
    expect(res.containerId).toBe('178900000000000009');
    const body = new URLSearchParams(calls[0]!.init?.body as string);
    expect(body.get('media_type')).toBe('REELS');
    expect(body.get('video_url')).toBe('https://w.example/m/tmp/1760000000000-u.mp4');
    expect(body.get('caption')).toBeNull();
  });

  it('getIgContainerStatus 與 publishIgContainer', async () => {
    const { calls: c1, fetcher: f1 } = recorder('{"status_code":"FINISHED","id":"1789"}');
    const st = await getIgContainerStatus({ containerId: '1789', pageToken: 'PAGE_T' }, f1);
    expect(st).toEqual({ status: 'FINISHED', errorMessage: null });
    expect(c1[0]!.url).toContain('/1789?fields=status_code%2Cstatus&access_token=PAGE_T');

    const { calls: c2, fetcher: f2 } = recorder('{"id":179900000000000055}');
    const pub = await publishIgContainer(
      { igUserId: '17841400000000001', pageToken: 'PAGE_T', creationId: '1789' },
      f2,
    );
    expect(pub.mediaId).toBe('179900000000000055');
    expect(c2[0]!.url).toBe(`${FB_GRAPH_BASE}/17841400000000001/media_publish`);
    expect(new URLSearchParams(c2[0]!.init?.body as string).get('creation_id')).toBe('1789');
  });

  it('waitForContainerReady 輪詢直到 FINISHED,或於 ERROR 時拋錯', async () => {
    const seq = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED'];
    let idx = 0;
    const sleeps: number[] = [];
    const finalStatus = await waitForContainerReady(
      async () => ({ status: seq[idx++]!, errorMessage: null }),
      {
        delaysMs: [10, 20],
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    expect(finalStatus).toBe('FINISHED');
    expect(sleeps).toEqual([10, 20]);

    await expect(
      waitForContainerReady(
        async () => ({ status: 'ERROR', errorMessage: 'Invalid video aspect ratio' }),
        { sleep: async () => {} },
      ),
    ).rejects.toThrow('Invalid video aspect ratio');
  });
});
