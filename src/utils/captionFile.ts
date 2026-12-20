/**
 * 同名說明檔帶入(2026-12-20,VIDEO-PIPELINE-PLAN §7 交接約定):
 * 選檔時可同時選媒體檔與同名 .txt(如 clip01.mp4 + clip01.txt),說明欄空白時自動帶入。
 * 純邏輯——說明檔只在瀏覽器記憶體讀取,不落地(落地的只有使用者確認後的說明文字,同手打)。
 */

/** 說明檔上限:說明是短文字,64KB 已遠超任一平台字數上限;擋住誤選大檔。 */
export const CAPTION_FILE_MAX_BYTES = 64 * 1024;

interface NamedFile {
  name: string;
  type: string;
}

/** 是否為說明文字檔:副檔名 .txt(不分大小寫)或 MIME text/plain。 */
export function isCaptionTextFile(file: NamedFile): boolean {
  return /\.txt$/i.test(file.name) || file.type === 'text/plain';
}

/** 去掉最後一個副檔名(`clip01.final.mp4` → `clip01.final`);無副檔名回原名。 */
export function fileStem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export interface MediaCaptionPair<F extends NamedFile> {
  /** 第一個非說明檔的檔案(媒體);沒有則 null。 */
  media: F | null;
  /** 與媒體同名(主檔名不分大小寫)的說明檔;沒有則 null。 */
  captionFile: F | null;
  /** 有選說明檔、但沒有任何一個與媒體同名(或根本沒選媒體)。 */
  unmatchedCaption: boolean;
}

/** 從一次選取的多個檔案中,配出「媒體 + 同名說明檔」。 */
export function pairMediaAndCaption<F extends NamedFile>(files: readonly F[]): MediaCaptionPair<F> {
  const texts = files.filter(isCaptionTextFile);
  const media = files.find((f) => !isCaptionTextFile(f)) ?? null;
  if (!media) {
    return { media: null, captionFile: null, unmatchedCaption: texts.length > 0 };
  }
  const stem = fileStem(media.name).toLowerCase();
  const captionFile = texts.find((t) => fileStem(t.name).toLowerCase() === stem) ?? null;
  return { media, captionFile, unmatchedCaption: texts.length > 0 && captionFile === null };
}

/** 說明文字正規化:去 UTF-8 BOM、CRLF/CR → LF、去頭尾空白。 */
export function normalizeCaptionText(raw: string): string {
  return raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
}

export type CaptionFileResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'too_large' | 'empty' | 'read_failed' };

/** 讀取說明檔(UTF-8);超過上限、內容空白、讀取失敗皆回原因,不拋。 */
export async function readCaptionFile(file: {
  size: number;
  text(): Promise<string>;
}): Promise<CaptionFileResult> {
  if (file.size > CAPTION_FILE_MAX_BYTES) return { ok: false, reason: 'too_large' };
  let raw: string;
  try {
    raw = await file.text();
  } catch {
    return { ok: false, reason: 'read_failed' };
  }
  const text = normalizeCaptionText(raw);
  return text ? { ok: true, text } : { ok: false, reason: 'empty' };
}
