/** 媒體附件卡:編輯器的第一公民——選檔、預覽、類型/大小標示(檔案僅記憶體,預覽用 URL.createObjectURL)。 */
import { useState } from 'react';
import {
  AUDIO_KIND_HINT,
  CAPTION_FILE_APPLIED,
  CAPTION_FILE_ERROR,
  CAPTION_FILE_NO_MEDIA,
  CAPTION_FILE_SKIPPED_NONEMPTY,
  CAPTION_FILE_UNMATCHED,
  CAPTION_HEADING,
  CAPTION_HINT,
  CAPTION_PLACEHOLDER,
  MEDIA_COMPRESS_BTN,
  MEDIA_COMPRESS_DONE,
  MEDIA_COMPRESS_FAILED,
  MEDIA_COMPRESS_STILL_LARGE,
  MEDIA_COMPRESSING,
  MEDIA_HEADING,
  MEDIA_KIND_LABEL,
  MEDIA_OVERSIZED_GIF_HINT,
  MEDIA_OVERSIZED_HINT,
  MEDIA_PICK,
  MEDIA_REMOVE,
  MEDIA_RULES,
} from '../constants';
import { pairMediaAndCaption, readCaptionFile } from '../utils/captionFile';
import { formatBytes } from '../utils/format';
import {
  compressPhotoToLimit,
  isGifFile,
  isOversizedPhoto,
  needsPhotoCompression,
} from '../utils/imageCompress';
import { detectMediaKind } from '../utils/mediaKind';
import type { MediaKind } from '../types';
import AiCaption from './AiCaption';

/** 媒體格式 + 同名說明檔(.txt)可一起選。 */
const ACCEPT = 'image/jpeg,image/png,image/gif,image/bmp,image/tiff,video/*,.txt,text/plain';

interface MediaPickerProps {
  file: File | null;
  previewUrl: string | null;
  onPick: (file: File) => void;
  onRemove: () => void;
  caption: string;
  onCaptionChange: (value: string) => void;
  /** toast 通知(AI 生成說明與大圖壓縮提示走這裡)。 */
  onNotice: (text: string) => void;
}

export default function MediaPicker({
  file,
  previewUrl,
  onPick,
  onRemove,
  caption,
  onCaptionChange,
  onNotice,
}: MediaPickerProps) {
  const [compressing, setCompressing] = useState(false);
  const kind: MediaKind | null = file ? detectMediaKind(file.type, file.name) : null;
  const oversized = file ? isOversizedPhoto(file) : false;
  const canCompress = file ? needsPhotoCompression(file) : false;
  const oversizedGif = file ? oversized && isGifFile(file) : false;

  // 選檔:可一次選媒體 + 同名 .txt;說明欄空白才帶入,已有內容不覆寫(只提示)
  const handleSelect = async (picked: File[]) => {
    const { media, captionFile, unmatchedCaption } = pairMediaAndCaption(picked);
    if (!media) {
      if (unmatchedCaption) onNotice(CAPTION_FILE_NO_MEDIA);
      return;
    }
    onPick(media);
    if (!captionFile) {
      if (unmatchedCaption) onNotice(CAPTION_FILE_UNMATCHED);
      return;
    }
    if (caption.trim()) {
      onNotice(CAPTION_FILE_SKIPPED_NONEMPTY(captionFile.name));
      return;
    }
    const res = await readCaptionFile(captionFile);
    if (res.ok) {
      onCaptionChange(res.text);
      onNotice(CAPTION_FILE_APPLIED(captionFile.name));
    } else {
      onNotice(CAPTION_FILE_ERROR[res.reason](captionFile.name));
    }
  };

  const handleCompress = async () => {
    if (!file || compressing) return;
    setCompressing(true);
    try {
      const res = await compressPhotoToLimit(file);
      if (res.ok) {
        onPick(res.file);
        onNotice(
          MEDIA_COMPRESS_DONE(
            formatBytes(res.originalBytes),
            formatBytes(res.compressedBytes),
            `${res.width}×${res.height}`,
          ),
        );
      } else if (res.reason === 'still_too_large') {
        onNotice(MEDIA_COMPRESS_STILL_LARGE);
      } else if (res.reason === 'gif_unsupported') {
        onNotice(MEDIA_OVERSIZED_GIF_HINT);
      } else {
        onNotice(MEDIA_COMPRESS_FAILED);
      }
    } finally {
      setCompressing(false);
    }
  };

  return (
    <>
      <section className="card" style={{ padding: 24 }} aria-labelledby="media-heading">
        <h2 id="media-heading" className="t-card-title" style={{ margin: '0 0 10px' }}>
          {MEDIA_HEADING}
        </h2>
        <ul style={{ listStyle: 'none', margin: '0 0 14px', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {MEDIA_RULES.map((rule) => (
            <li key={rule} className="t-sub">
              · {rule}
            </li>
          ))}
        </ul>
        {file && kind ? (
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {previewUrl && kind === 'image' && (
              <img
                src={previewUrl}
                alt={file.name}
                style={{ maxWidth: 220, maxHeight: 160, borderRadius: 10, border: '1px solid var(--border-3)' }}
              />
            )}
            {previewUrl && kind === 'video' && (
              <video src={previewUrl} controls style={{ maxWidth: 260, maxHeight: 160, borderRadius: 10 }} />
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 180, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="pill pill-brand">{MEDIA_KIND_LABEL[kind]}</span>
                <span className="t-item-title" style={{ wordBreak: 'break-all' }}>
                  {file.name}
                </span>
              </div>
              <span className="t-sub t-num" style={{ color: oversized ? 'var(--error)' : 'var(--text-sub)' }}>
                {formatBytes(file.size)}
              </span>
              {canCompress && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                  <span className="t-sub" style={{ color: 'var(--error)' }}>{MEDIA_OVERSIZED_HINT}</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleCompress}
                    disabled={compressing}
                  >
                    {compressing ? MEDIA_COMPRESSING : MEDIA_COMPRESS_BTN}
                  </button>
                </div>
              )}
              {oversizedGif && (
                <span className="t-sub" style={{ color: 'var(--error)' }}>{MEDIA_OVERSIZED_GIF_HINT}</span>
              )}
              {kind === 'audio' && (
                <span className="t-sub" style={{ color: 'var(--accent)' }}>{AUDIO_KIND_HINT}</span>
              )}
              <div>
                <button type="button" className="btn btn-outline" onClick={onRemove} disabled={compressing}>
                  {MEDIA_REMOVE}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label
            className="btn btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              border: '1px dashed var(--border-3)',
              cursor: 'pointer',
            }}
          >
            {MEDIA_PICK}
            <input
              type="file"
              accept={ACCEPT}
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = ''; // 允許重選同名檔
                if (picked.length > 0) void handleSelect(picked);
              }}
            />
          </label>
        )}
      </section>

      <section className="card" style={{ padding: 24 }} aria-labelledby="caption-heading">
        <h2 id="caption-heading" className="t-card-title" style={{ margin: '0 0 4px', color: 'var(--text-sub)' }}>
          {CAPTION_HEADING}
        </h2>
        <p className="t-sub" style={{ margin: '0 0 10px' }}>{CAPTION_HINT}</p>
        <textarea
          aria-labelledby="caption-heading"
          className="text-input"
          rows={3}
          value={caption}
          placeholder={CAPTION_PLACEHOLDER}
          onChange={(e) => onCaptionChange(e.target.value)}
        />
        {/* AI 看圖生說明(D8 一期):掛在說明欄正下方,帶入=覆寫說明(結果 Modal 可編輯=人審窗口) */}
        <AiCaption file={file} kind={kind} onApplyCaption={onCaptionChange} onNotice={onNotice} />
      </section>
    </>
  );
}
