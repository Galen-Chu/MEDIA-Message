import { describe, expect, it } from 'vitest';
import {
  CAPTION_FILE_MAX_BYTES,
  fileStem,
  isCaptionTextFile,
  normalizeCaptionText,
  pairMediaAndCaption,
  readCaptionFile,
} from './captionFile';

const f = (name: string, type = '') => ({ name, type });

describe('isCaptionTextFile', () => {
  it('.txt 不分大小寫或 MIME text/plain 視為說明檔', () => {
    expect(isCaptionTextFile(f('a.txt'))).toBe(true);
    expect(isCaptionTextFile(f('A.TXT'))).toBe(true);
    expect(isCaptionTextFile(f('note', 'text/plain'))).toBe(true);
  });
  it('媒體檔與其他文字格式不算', () => {
    expect(isCaptionTextFile(f('clip.mp4', 'video/mp4'))).toBe(false);
    expect(isCaptionTextFile(f('clip.srt', 'application/x-subrip'))).toBe(false);
    expect(isCaptionTextFile(f('txt.png', 'image/png'))).toBe(false);
  });
});

describe('fileStem', () => {
  it('只去最後一個副檔名', () => {
    expect(fileStem('clip01.mp4')).toBe('clip01');
    expect(fileStem('clip01.final.mp4')).toBe('clip01.final');
  });
  it('無副檔名或點開頭的檔名回原名', () => {
    expect(fileStem('clip01')).toBe('clip01');
    expect(fileStem('.hidden')).toBe('.hidden');
  });
});

describe('pairMediaAndCaption', () => {
  it('媒體 + 同名說明檔(順序不拘、主檔名不分大小寫)', () => {
    const txt = f('Clip01.TXT', 'text/plain');
    const mp4 = f('clip01.mp4', 'video/mp4');
    expect(pairMediaAndCaption([txt, mp4])).toEqual({ media: mp4, captionFile: txt, unmatchedCaption: false });
  });
  it('只選媒體:無說明檔、不算未配對', () => {
    const png = f('a.png', 'image/png');
    expect(pairMediaAndCaption([png])).toEqual({ media: png, captionFile: null, unmatchedCaption: false });
  });
  it('說明檔與媒體不同名:不帶入並標記未配對', () => {
    const png = f('a.png', 'image/png');
    expect(pairMediaAndCaption([png, f('b.txt')])).toEqual({ media: png, captionFile: null, unmatchedCaption: true });
  });
  it('只選說明檔:無媒體、標記未配對', () => {
    expect(pairMediaAndCaption([f('a.txt')])).toEqual({ media: null, captionFile: null, unmatchedCaption: true });
  });
  it('多個說明檔時挑同名那個;多個媒體取第一個', () => {
    const a = f('a.mp4', 'video/mp4');
    const b = f('b.mp4', 'video/mp4');
    const aTxt = f('a.txt');
    expect(pairMediaAndCaption([f('z.txt'), a, b, aTxt])).toEqual({ media: a, captionFile: aTxt, unmatchedCaption: false });
  });
  it('空選取', () => {
    expect(pairMediaAndCaption([])).toEqual({ media: null, captionFile: null, unmatchedCaption: false });
  });
});

describe('normalizeCaptionText', () => {
  it('去 BOM、CRLF/CR 轉 LF、去頭尾空白,保留內文換行', () => {
    expect(normalizeCaptionText('﻿  第一行\r\n第二行\r第三行\n\n')).toBe('第一行\n第二行\n第三行');
  });
});

describe('readCaptionFile', () => {
  const textFile = (content: string, size = content.length) => ({ size, text: async () => content });

  it('讀取並正規化', async () => {
    await expect(readCaptionFile(textFile('﻿說明 #標籤\r\n'))).resolves.toEqual({ ok: true, text: '說明 #標籤' });
  });
  it('超過上限不讀取', async () => {
    let read = false;
    const big = { size: CAPTION_FILE_MAX_BYTES + 1, text: async () => ((read = true), 'x') };
    await expect(readCaptionFile(big)).resolves.toEqual({ ok: false, reason: 'too_large' });
    expect(read).toBe(false);
  });
  it('內容空白', async () => {
    await expect(readCaptionFile(textFile(' \r\n '))).resolves.toEqual({ ok: false, reason: 'empty' });
  });
  it('讀取失敗不拋', async () => {
    const broken = { size: 1, text: () => Promise.reject(new Error('io')) };
    await expect(readCaptionFile(broken)).resolves.toEqual({ ok: false, reason: 'read_failed' });
  });
  it('真實 File(UTF-8 中文)', async () => {
    const file = new File(['影片說明'], 'clip.txt', { type: 'text/plain' });
    await expect(readCaptionFile(file)).resolves.toEqual({ ok: true, text: '影片說明' });
  });
});
