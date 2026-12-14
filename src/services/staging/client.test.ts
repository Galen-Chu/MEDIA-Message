import { describe, expect, it } from 'vitest';
import {
  buildThreadsAuthUrl,
  createThreadsContainer,
  deleteFromStaging,
  publishThreadsContainer,
  resolveStagingContentType,
  StagingError,
  uploadToStaging,
} from './client';

const BASE = 'https://media-worker.example';

function recorder(json: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return new Response(JSON.stringify(json), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { calls, fetcher };
}

describe('staging/client(R2 暫存與 Threads Worker 請求形狀)', () => {
  it('uploadToStaging 送出 Content-Type 與檔案本體並解析回應', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' });
    const { calls, fetcher } = recorder(
      {
        key: 'tmp/1760000000000-u.jpg',
        url: `${BASE}/m/tmp/1760000000000-u.jpg`,
        deleteToken: 'tok_123',
        expiresAt: 1760000900000,
        contentType: 'image/jpeg',
        size: 3,
        kind: 'image',
      },
      201,
    );
    const res = await uploadToStaging(file, { baseUrl: BASE, fetcher });
    expect(calls[0]!.url).toBe(`${BASE}/api/staging/upload`);
    expect(calls[0]!.init?.method).toBe('POST');
    expect((calls[0]!.init?.headers as Record<string, string>)['Content-Type']).toBe('image/jpeg');
    expect(res.url).toBe(`${BASE}/m/tmp/1760000000000-u.jpg`);
    expect(res.deleteToken).toBe('tok_123');
  });

  it('deleteFromStaging 帶 X-Delete-Token 刪除,網路失敗時靜默回 false 不拋錯', async () => {
    const { calls, fetcher } = recorder({ deleted: true });
    const ok = await deleteFromStaging('tmp/1760000000000-u.jpg', 'tok_123', { baseUrl: BASE, fetcher });
    expect(ok).toBe(true);
    expect(calls[0]!.url).toBe(`${BASE}/api/staging/tmp/1760000000000-u.jpg`);
    expect(calls[0]!.init?.method).toBe('DELETE');
    expect((calls[0]!.init?.headers as Record<string, string>)['X-Delete-Token']).toBe('tok_123');

    const failOk = await deleteFromStaging('tmp/1760000000000-u.jpg', 'tok_123', {
      baseUrl: BASE,
      fetcher: async () => {
        throw new Error('offline');
      },
    });
    expect(failOk).toBe(false);
  });

  it('413/415 錯誤對應為 too_large / invalid_file StagingError', async () => {
    const file = new File([new Uint8Array([1])], 'big.jpg', { type: 'image/jpeg' });
    const { fetcher: f413 } = recorder({ error: 'payload_too_large' }, 413);
    await expect(uploadToStaging(file, { baseUrl: BASE, fetcher: f413 })).rejects.toMatchObject({
      code: 'too_large',
    });

    const { fetcher: f415 } = recorder({ error: 'unsupported_media_type' }, 415);
    await expect(uploadToStaging(file, { baseUrl: BASE, fetcher: f415 })).rejects.toBeInstanceOf(StagingError);
  });

  it('Threads 容器建立與發佈(附帶 stagingKey + deleteToken)', async () => {
    expect(buildThreadsAuthUrl('inst_abc12345', BASE)).toBe(
      `${BASE}/auth/threads/start?install=inst_abc12345`,
    );

    const { calls: c1, fetcher: f1 } = recorder({ containerId: '179000000000000009' });
    const created = await createThreadsContainer(
      { installId: 'inst_abc12345', mediaType: 'IMAGE', mediaUrl: `${BASE}/m/tmp/a.jpg`, text: 'hi' },
      { baseUrl: BASE, fetcher: f1 },
    );
    expect(created.containerId).toBe('179000000000000009');
    expect(c1[0]!.url).toBe(`${BASE}/api/threads/container`);

    const { calls: c2, fetcher: f2 } = recorder({ postId: '180000000000000099', stagingDeleted: true });
    const pub = await publishThreadsContainer(
      {
        installId: 'inst_abc12345',
        creationId: '179000000000000009',
        stagingKey: 'tmp/a.jpg',
        deleteToken: 'tok_123',
      },
      { baseUrl: BASE, fetcher: f2 },
    );
    expect(pub).toEqual({ postId: '180000000000000099', stagingDeleted: true });
    expect(JSON.parse(c2[0]!.init!.body as string)).toMatchObject({
      stagingKey: 'tmp/a.jpg',
      deleteToken: 'tok_123',
    });
  });

  it('resolveStagingContentType 可從副檔名備援判斷', () => {
    expect(resolveStagingContentType({ name: 'clip.MOV', type: '' })).toBe('video/quicktime');
    expect(resolveStagingContentType({ name: 'pic.jpeg', type: '' })).toBe('image/jpeg');
  });
});
