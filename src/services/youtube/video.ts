/**
 * 影片中繼資料組裝與發佈計畫解析(純邏輯,node 環境可測)。
 * YouTube 的標題/說明限制以 UTF-8 位元組計(中文 3 bytes/字),不是字數。
 */
import { YoutubeError } from './errors';

export const YT_TITLE_MAX_BYTES = 100;
export const YT_DESCRIPTION_MAX_BYTES = 5000;

/** 以 UTF-8 位元組為單位截斷,完整保留 code point(不切壞中文字/emoji)。 */
export function clampUtf8(text: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  let out = '';
  let used = 0;
  for (const ch of text) {
    const size = encoder.encode(ch).length;
    if (used + size > maxBytes) break;
    out += ch;
    used += size;
  }
  return out;
}

export type PrivacyStatus = 'public' | 'private' | 'unlisted';

/** videos.insert 的 snippet+status 中繼資料(送進 resumable session 起始請求)。 */
export interface VideoMetadata {
  snippet: { title: string; description: string; categoryId: string };
  status: {
    privacyStatus: PrivacyStatus;
    selfDeclaredMadeForKids: false;
    /** 僅 privacyStatus 為 private 時有效:到點後 YouTube 自動轉公開。 */
    publishAt?: string;
  };
}

export function buildVideoMetadata(input: {
  title: string;
  description: string;
  privacyStatus: PrivacyStatus;
  publishAt?: string;
}): VideoMetadata {
  const metadata: VideoMetadata = {
    snippet: {
      title: clampUtf8(input.title.trim() || '未命名影片', YT_TITLE_MAX_BYTES),
      description: clampUtf8(input.description, YT_DESCRIPTION_MAX_BYTES),
      categoryId: '22', // People & Blogs
    },
    status: { privacyStatus: input.privacyStatus, selfDeclaredMadeForKids: false },
  };
  if (input.publishAt && input.privacyStatus === 'private') {
    metadata.status.publishAt = input.publishAt;
  }
  return metadata;
}

export type YoutubePublishPlan =
  | { mode: 'now'; privacyStatus: PrivacyStatus }
  | { mode: 'schedule'; privacyStatus: 'private'; publishAt: string; scheduledAtMs: number };

/**
 * 解析發佈計畫:
 * - 'now':依使用者選定的隱私狀態立即上傳(private/unlisted/public)
 * - 'schedule':以 private + publishAt(ISO UTC)預約(YouTube 原生排程——零後端,到點自動公開)
 * publishAtLocal 為 datetime-local 值(YYYY-MM-DDTHH:mm);時間已過或空則拒絕。
 */
export function resolveYoutubePlan(
  mode: 'now' | 'schedule',
  privacyStatus: PrivacyStatus,
  publishAtLocal: string,
  now: Date = new Date(),
): YoutubePublishPlan {
  if (mode === 'now') return { mode: 'now', privacyStatus };
  const dt = new Date(publishAtLocal);
  if (!publishAtLocal || Number.isNaN(dt.getTime()) || dt.getTime() <= now.getTime()) {
    throw new YoutubeError('invalid_request', `past or empty publishAt: ${publishAtLocal}`);
  }
  return {
    mode: 'schedule',
    privacyStatus: 'private',
    publishAt: dt.toISOString(),
    scheduledAtMs: dt.getTime(),
  };
}

/** 依檔名或說明首行推導預設影片標題(截斷至 100 UTF-8 bytes)。 */
export function defaultYoutubeTitle(fileName: string, caption: string): string {
  const firstLine = caption
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstLine) return clampUtf8(firstLine, YT_TITLE_MAX_BYTES);
  const trimmed = fileName.trim();
  const dot = trimmed.lastIndexOf('.');
  const stem = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  return clampUtf8(stem || '未命名影片', YT_TITLE_MAX_BYTES);
}
