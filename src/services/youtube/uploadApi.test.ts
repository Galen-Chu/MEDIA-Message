import { describe, expect, it, vi } from 'vitest';
import { YOUTUBE_UPLOAD_URL } from './config';
import { YoutubeError } from './errors';
import { createUploadSession, type Fetcher } from './uploadApi';
import { buildVideoMetadata } from './video';

describe('createUploadSession 請求形狀與錯誤分類', () => {
  it('送出官方 resumable 端點、Bearer token、X-Upload-* 標頭與 snippet/status JSON', async () => {
    const fetcher = vi.fn<Fetcher>(async () =>
      new Response(null, {
        status: 200,
        headers: { Location: 'https://upload.example/session/1' },
      }),
    );
    const meta = buildVideoMetadata({
      title: '測試影片',
      description: '說明內文',
      privacyStatus: 'private',
      publishAt: '2030-01-01T01:00:00.000Z',
    });

    const location = await createUploadSession(
      'yt-token-1',
      { size: 12345, type: 'video/mp4' },
      meta,
      fetcher,
    );

    expect(location).toBe('https://upload.example/session/1');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(YOUTUBE_UPLOAD_URL);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      Authorization: 'Bearer yt-token-1',
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': '12345',
      'X-Upload-Content-Type': 'video/mp4',
    });
    expect(JSON.parse(String(init?.body))).toEqual(meta);
  });

  it('缺 Location 標頭回 parse;403 quota 回 quota;401 回 unauthorized', async () => {
    const meta = buildVideoMetadata({ title: 't', description: '', privacyStatus: 'private' });
    await expect(
      createUploadSession('tok', { size: 10, type: 'video/mp4' }, meta, async () => new Response(null, { status: 200 })),
    ).rejects.toMatchObject({ code: 'parse' });

    await expect(
      createUploadSession(
        'tok',
        { size: 10, type: 'video/mp4' },
        meta,
        async () => new Response('{"error":{"errors":[{"reason":"quotaExceeded"}]}}', { status: 403 }),
      ),
    ).rejects.toMatchObject({ code: 'quota' });

    await expect(
      createUploadSession('tok', { size: 10, type: 'video/mp4' }, meta, async () => new Response('unauth', { status: 401 })),
    ).rejects.toBeInstanceOf(YoutubeError);
  });
});
