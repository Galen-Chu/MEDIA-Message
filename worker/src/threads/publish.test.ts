import { describe, expect, it } from 'vitest';
import { THREADS_GRAPH_BASE, THREADS_TEXT_MAX } from '../config';
import {
  createMediaContainer,
  getContainerStatus,
  publishContainer,
  ThreadsApiError,
} from './publish';

function recorder(raw: string, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return new Response(raw, { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, fetcher };
}

describe('Threads 媒體兩階段發佈(斷言完整請求形狀與 >2^53 ID 精度)', () => {
  it('createMediaContainer(IMAGE):URL、Authorization Bearer、media_type=IMAGE、image_url、text', async () => {
    // 18 位數 JSON number(超過 JS Number.MAX_SAFE_INTEGER)
    const { calls, fetcher } = recorder('{"id":179000000000000009}');
    const res = await createMediaContainer(
      {
        userId: '25000000000000001',
        accessToken: 'TH_TOKEN',
        mediaType: 'IMAGE',
        mediaUrl: 'https://worker.example/m/tmp/1760000000000-uuid.jpg',
        text: '今日圖文',
      },
      fetcher,
    );
    expect(res.containerId).toBe('179000000000000009');
    expect(calls[0]!.url).toBe(`${THREADS_GRAPH_BASE}/25000000000000001/threads`);
    expect(calls[0]!.init?.method).toBe('POST');
    const headers = calls[0]!.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer TH_TOKEN');
    const body = new URLSearchParams(calls[0]!.init?.body as string);
    expect(body.get('media_type')).toBe('IMAGE');
    expect(body.get('image_url')).toBe('https://worker.example/m/tmp/1760000000000-uuid.jpg');
    expect(body.get('video_url')).toBeNull();
    expect(body.get('text')).toBe('今日圖文');
  });

  it('createMediaContainer(VIDEO):使用 video_url 且空說明不送 text 欄', async () => {
    const { calls, fetcher } = recorder('{"id":"179000000000000012"}');
    const res = await createMediaContainer(
      {
        userId: '25000000000000001',
        accessToken: 'TH_TOKEN',
        mediaType: 'VIDEO',
        mediaUrl: 'https://worker.example/m/tmp/1760000000000-uuid.mp4',
        text: '   ',
      },
      fetcher,
    );
    expect(res.containerId).toBe('179000000000000012');
    const body = new URLSearchParams(calls[0]!.init?.body as string);
    expect(body.get('media_type')).toBe('VIDEO');
    expect(body.get('video_url')).toBe('https://worker.example/m/tmp/1760000000000-uuid.mp4');
    expect(body.get('image_url')).toBeNull();
    expect(body.get('text')).toBeNull();
  });

  it('createMediaContainer:拒絕非 HTTPS 網址或超過 500 字說明', async () => {
    const { fetcher } = recorder('{"id":"1"}');
    await expect(
      createMediaContainer(
        { userId: '1', accessToken: 'T', mediaType: 'IMAGE', mediaUrl: 'http://insecure.example/a.jpg' },
        fetcher,
      ),
    ).rejects.toBeInstanceOf(ThreadsApiError);
    await expect(
      createMediaContainer(
        {
          userId: '1',
          accessToken: 'T',
          mediaType: 'IMAGE',
          mediaUrl: 'https://ok.example/a.jpg',
          text: '字'.repeat(THREADS_TEXT_MAX + 1),
        },
        fetcher,
      ),
    ).rejects.toBeInstanceOf(ThreadsApiError);
  });

  it('getContainerStatus:解析 status 與 error_message', async () => {
    const { calls, fetcher } = recorder('{"id":"999","status":"ERROR","error_message":"Unsupported video codec"}');
    const res = await getContainerStatus({ containerId: '999', accessToken: 'TH_TOKEN' }, fetcher);
    expect(calls[0]!.url).toBe(`${THREADS_GRAPH_BASE}/999?fields=status,error_message`);
    expect(res).toEqual({ status: 'ERROR', errorMessage: 'Unsupported video codec' });
  });

  it('publishContainer:送 creation_id 並精確抽取 >2^53 postId', async () => {
    const { calls, fetcher } = recorder('{"id":180000000000000077}');
    const res = await publishContainer(
      { userId: '25000000000000001', accessToken: 'TH_TOKEN', creationId: '179000000000000009' },
      fetcher,
    );
    expect(res.postId).toBe('180000000000000077');
    expect(calls[0]!.url).toBe(`${THREADS_GRAPH_BASE}/25000000000000001/threads_publish`);
    const body = new URLSearchParams(calls[0]!.init?.body as string);
    expect(body.get('creation_id')).toBe('179000000000000009');
  });
});
