import { describe, expect, it } from 'vitest';
import { YoutubeError } from './errors';
import {
  YT_TITLE_MAX_BYTES,
  buildVideoMetadata,
  clampUtf8,
  defaultYoutubeTitle,
  resolveYoutubePlan,
} from './video';

describe('clampUtf8', () => {
  it('以位元組為單位截斷:中文 3 bytes/字,ASCII 1 byte/字', () => {
    expect(clampUtf8('abcdefghij', 5)).toBe('abcde');
    expect(clampUtf8('一二三四五', 9)).toBe('一二三');
    expect(clampUtf8('一二三四五', 10)).toBe('一二三');
    expect(clampUtf8('一二三四五', 12)).toBe('一二三四');
  });

  it('不切壞 emoji(以 code point 迭代)', () => {
    expect(clampUtf8('a✨b', 4)).toBe('a✨');
  });
});

describe('buildVideoMetadata', () => {
  it('標題空白退回未命名影片;超長標題截斷至 100 UTF-8 bytes 以內', () => {
    const empty = buildVideoMetadata({ title: '  ', description: '說', privacyStatus: 'private' });
    expect(empty.snippet.title).toBe('未命名影片');
    expect(empty.status.selfDeclaredMadeForKids).toBe(false);
    expect(empty.status.publishAt).toBeUndefined();

    const long = buildVideoMetadata({ title: '標'.repeat(50), description: '', privacyStatus: 'public' });
    expect(new TextEncoder().encode(long.snippet.title).length).toBeLessThanOrEqual(YT_TITLE_MAX_BYTES);
  });

  it('publishAt 僅在 private 時帶入(YouTube 原生排程規則)', () => {
    const scheduled = buildVideoMetadata({
      title: 't',
      description: 'd',
      privacyStatus: 'private',
      publishAt: '2030-01-01T01:00:00.000Z',
    });
    expect(scheduled.status.publishAt).toBe('2030-01-01T01:00:00.000Z');
    const notPrivate = buildVideoMetadata({
      title: 't',
      description: 'd',
      privacyStatus: 'unlisted',
      publishAt: '2030-01-01T01:00:00.000Z',
    });
    expect(notPrivate.status.publishAt).toBeUndefined();
  });
});

describe('resolveYoutubePlan', () => {
  const NOW = new Date('2026-12-13T12:00:00');

  it('now 模式保留使用者選定的隱私狀態', () => {
    expect(resolveYoutubePlan('now', 'unlisted', '', NOW)).toEqual({
      mode: 'now',
      privacyStatus: 'unlisted',
    });
    expect(resolveYoutubePlan('now', 'private', '', NOW)).toEqual({
      mode: 'now',
      privacyStatus: 'private',
    });
  });

  it('schedule 模式強制 private + ISO UTC publishAt', () => {
    const plan = resolveYoutubePlan('schedule', 'public', '2030-01-01T09:30', NOW);
    expect(plan.mode).toBe('schedule');
    if (plan.mode === 'schedule') {
      expect(plan.privacyStatus).toBe('private');
      expect(plan.publishAt).toMatch(/^2030-01-01T.*Z$/);
      expect(plan.scheduledAtMs).toBeGreaterThan(NOW.getTime());
    }
  });

  it('空白或過去的時間拒絕(invalid_request)', () => {
    expect(() => resolveYoutubePlan('schedule', 'private', '', NOW)).toThrow(YoutubeError);
    expect(() => resolveYoutubePlan('schedule', 'private', '2020-01-01T09:30', NOW)).toThrow(YoutubeError);
  });
});

describe('defaultYoutubeTitle', () => {
  it('有說明時優先取首個非空行,否則退回檔名去副檔名', () => {
    expect(defaultYoutubeTitle('clip.mp4', '\n  第一行標題 \n第二行說明')).toBe('第一行標題');
    expect(defaultYoutubeTitle('my.vlog.mp4', '   ')).toBe('my.vlog');
    expect(defaultYoutubeTitle('', '')).toBe('未命名影片');
  });
});
