/**
 * 發佈面板(M1 Facebook 粉專 + M2 YouTube + M3 Instagram / Threads):
 * - 頂部四平台切換 chips(預設 Facebook 粉專,相容既有流程與 E2E)
 * - 各平台皆採「未設 env = 降級建置、不失敗」原則
 * - Facebook / YouTube:瀏覽器直傳＋平台原生排程
 * - Instagram / Threads(M3):經由自管 Cloudflare R2 短期暫存圖床(發完即刪 + 15 分鐘 TTL)立即發佈
 */
import {
  FB_STATUS_LABEL,
  PUBLISH_BUTTON_NOW,
  PUBLISH_BUTTON_SCHEDULE,
  PUBLISH_CONNECT,
  PUBLISH_DEMO_NOTE,
  PUBLISH_DISCONNECT,
  PUBLISH_HEADING,
  PUBLISH_IG_BUTTON_NOW,
  PUBLISH_IG_DEMO_NOTE,
  PUBLISH_IG_HEADING,
  PUBLISH_IG_IMMEDIATE_NOTE,
  PUBLISH_IG_NO_ACCOUNT_NOTE,
  PUBLISH_MODE_LABEL,
  PUBLISH_MODE_NOW,
  PUBLISH_MODE_SCHEDULE,
  PUBLISH_PAGE_LABEL,
  PUBLISH_PLATFORM_LABEL,
  PUBLISH_PLATFORM_LABELS,
  PUBLISH_SCHEDULE_LABEL,
  PUBLISH_STAGE_LABEL,
  PUBLISH_STAGING_PRIVACY_NOTE,
  PUBLISH_TH_BUTTON_NOW,
  PUBLISH_TH_CONNECT,
  PUBLISH_TH_DEMO_NOTE,
  PUBLISH_TH_HEADING,
  PUBLISH_TH_IMMEDIATE_NOTE,
  PUBLISH_TH_UNCONFIGURED_NOTE,
  PUBLISH_UPLOADING,
  PUBLISH_YT_AUDIT_NOTE,
  PUBLISH_YT_BUTTON_NOW,
  PUBLISH_YT_BUTTON_SCHEDULE,
  PUBLISH_YT_CONNECT,
  PUBLISH_YT_DEMO_NOTE,
  PUBLISH_YT_HEADING,
  PUBLISH_YT_MODE_NOW,
  PUBLISH_YT_MODE_SCHEDULE,
  PUBLISH_YT_PRIVACY_LABEL,
  PUBLISH_YT_PRIVACY_LABELS,
  PUBLISH_YT_SCHEDULE_LABEL,
  PUBLISH_YT_TITLE_LABEL,
  PUBLISH_YT_TITLE_PLACEHOLDER,
  PUBLISH_YT_VIDEO_ONLY,
  TH_STATUS_LABEL,
  YT_STATUS_LABEL,
} from '../constants';
import type { FacebookPageInfo, FacebookStatus, PublishStage } from '../hooks/useFacebook';
import {
  THREADS_CAPTION_MAX,
  validateThreadsMedia,
  type ThreadsMediaStatus,
} from '../hooks/useThreadsMedia';
import type { YoutubeStatus } from '../hooks/useYoutube';
import { IG_CAPTION_MAX, validateIgMedia } from '../services/instagram/graph';
import { MEDIA_WORKER_ENABLED } from '../services/staging/config';
import type { PrivacyStatus } from '../services/youtube/video';
import type { MediaKind, PublishMode, PublishPlatform } from '../types';

interface PublishPanelProps {
  platform: PublishPlatform;
  onPlatformChange: (platform: PublishPlatform) => void;
  // ── Facebook / Instagram 共用 Meta Business Login ──
  fbStatus: FacebookStatus;
  fbErrorText: string | null;
  pages: FacebookPageInfo[];
  selectedPageId: string | null;
  onSelectPage: (pageId: string) => void;
  fbConnecting: boolean;
  fbPublishing: boolean;
  fbProgress: number | null;
  igStage: PublishStage;
  onFbConnect: () => void;
  onFbDisconnect: () => void;
  onFbPublish: () => void;
  onIgPublish: () => void;
  // ── YouTube (M2) ──
  ytStatus: YoutubeStatus;
  ytErrorText: string | null;
  ytConnecting: boolean;
  ytUploading: boolean;
  ytProgress: number | null;
  ytTitle: string;
  onYtTitleChange: (title: string) => void;
  ytPrivacy: PrivacyStatus;
  onYtPrivacyChange: (privacy: PrivacyStatus) => void;
  onYtConnect: () => void;
  onYtDisconnect: () => void;
  onYtUpload: () => void;
  // ── Threads (M3) ──
  thStatus: ThreadsMediaStatus;
  thErrorText: string | null;
  thPublishing: boolean;
  thStage: PublishStage;
  onThConnect: () => void;
  onThDisconnect: () => void;
  onThPublish: () => void;
  // ── 共用發佈欄位 ──
  file: File | null;
  caption: string;
  mediaKind: MediaKind | null;
  mode: PublishMode;
  onModeChange: (mode: PublishMode) => void;
  scheduleValue: string;
  onScheduleValueChange: (value: string) => void;
}

function statusPillClass(status: FacebookStatus | YoutubeStatus | ThreadsMediaStatus): string {
  if (status === 'connected') return 'pill pill-brand';
  if (status === 'error') return 'pill pill-accent';
  return 'pill pill-brand';
}

function PlatformChip({
  label,
  active,
  disabled,
  onClick,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className="t-sub"
      style={{
        fontWeight: active ? 'var(--weight-bold)' : 'var(--weight-medium)',
        padding: '5px 12px',
        borderRadius: 999,
        border: `1px solid ${active ? 'transparent' : 'var(--border-3)'}`,
        background: active ? 'var(--pill-brand-bg)' : 'var(--card)',
        color: active ? 'var(--brand)' : 'var(--text-sub)',
      }}
    >
      {label}
    </button>
  );
}

const HEADING_MAP: Record<PublishPlatform, string> = {
  facebook: PUBLISH_HEADING,
  youtube: PUBLISH_YT_HEADING,
  instagram: PUBLISH_IG_HEADING,
  threads: PUBLISH_TH_HEADING,
};

export default function PublishPanel(props: PublishPanelProps) {
  const {
    platform,
    onPlatformChange,
    fbStatus,
    fbErrorText,
    pages,
    selectedPageId,
    onSelectPage,
    fbConnecting,
    fbPublishing,
    fbProgress,
    igStage,
    onFbConnect,
    onFbDisconnect,
    onFbPublish,
    onIgPublish,
    ytStatus,
    ytErrorText,
    ytConnecting,
    ytUploading,
    ytProgress,
    ytTitle,
    onYtTitleChange,
    ytPrivacy,
    onYtPrivacyChange,
    onYtConnect,
    onYtDisconnect,
    onYtUpload,
    thStatus,
    thErrorText,
    thPublishing,
    thStage,
    onThConnect,
    onThDisconnect,
    onThPublish,
    file,
    caption,
    mediaKind,
    mode,
    onModeChange,
    scheduleValue,
    onScheduleValueChange,
  } = props;

  const busy = fbPublishing || ytUploading || thPublishing;
  const hasMedia = mediaKind !== null;
  const isVideo = mediaKind === 'video';
  const captionLen = Array.from(caption.trim()).length;

  const fbDisabled = fbStatus === 'disabled';
  const selectedPage = pages.find((p) => p.pageId === selectedPageId) ?? null;

  const canFbPublish =
    !fbDisabled &&
    fbStatus === 'connected' &&
    hasMedia &&
    !busy &&
    !fbConnecting &&
    (mode === 'now' || scheduleValue !== '');

  const ytDisabled = ytStatus === 'disabled';
  const canYtUpload =
    !ytDisabled &&
    ytStatus === 'connected' &&
    isVideo &&
    !busy &&
    !ytConnecting &&
    (mode === 'now' || scheduleValue !== '');

  const igDisabled = fbDisabled || !MEDIA_WORKER_ENABLED;
  const igFileCheck = file ? validateIgMedia(file) : null;
  const igCaptionTooLong = captionLen > IG_CAPTION_MAX;
  const canIgPublish =
    !igDisabled &&
    fbStatus === 'connected' &&
    Boolean(selectedPage?.igAccount) &&
    Boolean(igFileCheck?.ok) &&
    !igCaptionTooLong &&
    !busy &&
    !fbConnecting;

  const thDisabled = thStatus === 'disabled';
  const thFileCheck = file ? validateThreadsMedia(file) : null;
  const thCaptionTooLong = captionLen > THREADS_CAPTION_MAX;
  const canThPublish =
    !thDisabled &&
    thStatus === 'connected' &&
    Boolean(thFileCheck?.ok) &&
    !thCaptionTooLong &&
    !busy;

  const activeProgress =
    platform === 'youtube' ? ytProgress : platform === 'facebook' ? fbProgress : null;
  const activeStage =
    platform === 'instagram' ? igStage : platform === 'threads' ? thStage : null;
  const activeUploading =
    platform === 'youtube'
      ? ytUploading
      : platform === 'threads'
        ? thPublishing
        : fbPublishing;
  const activeErrorText =
    platform === 'youtube'
      ? ytErrorText
      : platform === 'threads'
        ? thErrorText
        : fbErrorText;

  return (
    <section className="card" style={{ padding: 24 }} aria-labelledby="publish-heading">
      <div
        role="group"
        aria-label={PUBLISH_PLATFORM_LABEL}
        style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}
      >
        <PlatformChip
          label={PUBLISH_PLATFORM_LABELS.facebook}
          active={platform === 'facebook'}
          disabled={busy}
          onClick={() => onPlatformChange('facebook')}
        />
        <PlatformChip
          label={PUBLISH_PLATFORM_LABELS.youtube}
          active={platform === 'youtube'}
          disabled={busy}
          onClick={() => onPlatformChange('youtube')}
        />
        <PlatformChip
          label={PUBLISH_PLATFORM_LABELS.instagram}
          active={platform === 'instagram'}
          disabled={busy}
          onClick={() => onPlatformChange('instagram')}
        />
        <PlatformChip
          label={PUBLISH_PLATFORM_LABELS.threads}
          active={platform === 'threads'}
          disabled={busy}
          onClick={() => onPlatformChange('threads')}
        />
      </div>

      <h2 id="publish-heading" className="t-card-title" style={{ margin: '0 0 12px' }}>
        {HEADING_MAP[platform]}
      </h2>

      {platform === 'facebook' &&
        (fbDisabled ? (
          <p className="t-body" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
            {PUBLISH_DEMO_NOTE}
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <span className={statusPillClass(fbStatus)}>{FB_STATUS_LABEL[fbStatus]}</span>
              {fbStatus === 'connected' || fbStatus === 'error' ? (
                <button type="button" className="btn btn-ghost" onClick={onFbDisconnect} disabled={busy}>
                  {PUBLISH_DISCONNECT}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onFbConnect}
                  disabled={fbConnecting || fbStatus === 'connecting'}
                >
                  {fbConnecting ? FB_STATUS_LABEL.connecting : PUBLISH_CONNECT}
                </button>
              )}
            </div>

            {fbStatus === 'connected' && (
              <>
                <div style={{ marginBottom: 12 }}>
                  <div className="field-label">{PUBLISH_PAGE_LABEL}</div>
                  <select
                    className="text-input"
                    value={selectedPageId ?? ''}
                    onChange={(e) => onSelectPage(e.target.value)}
                    aria-label={PUBLISH_PAGE_LABEL}
                  >
                    {pages.map((page) => (
                      <option key={page.pageId} value={page.pageId}>
                        {page.pageName}
                      </option>
                    ))}
                  </select>
                </div>

                <fieldset style={{ border: 'none', margin: '0 0 12px', padding: 0 }}>
                  <legend className="field-label" style={{ padding: 0 }}>
                    {PUBLISH_MODE_LABEL}
                  </legend>
                  <div className="t-body" style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="radio"
                        name="publish-mode"
                        checked={mode === 'now'}
                        onChange={() => onModeChange('now')}
                      />
                      {PUBLISH_MODE_NOW}
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="radio"
                        name="publish-mode"
                        checked={mode === 'schedule'}
                        onChange={() => onModeChange('schedule')}
                      />
                      {PUBLISH_MODE_SCHEDULE}
                    </label>
                  </div>
                </fieldset>

                {mode === 'schedule' && (
                  <div style={{ marginBottom: 12 }}>
                    <div className="field-label">{PUBLISH_SCHEDULE_LABEL}</div>
                    <input
                      type="datetime-local"
                      className="text-input"
                      value={scheduleValue}
                      onChange={(e) => onScheduleValueChange(e.target.value)}
                      aria-label={PUBLISH_SCHEDULE_LABEL}
                    />
                  </div>
                )}
              </>
            )}
          </>
        ))}

      {platform === 'youtube' &&
        (ytDisabled ? (
          <p className="t-body" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
            {PUBLISH_YT_DEMO_NOTE}
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <span className={statusPillClass(ytStatus)}>{YT_STATUS_LABEL[ytStatus]}</span>
              {ytStatus === 'connected' || ytStatus === 'error' ? (
                <button type="button" className="btn btn-ghost" onClick={onYtDisconnect} disabled={busy}>
                  {PUBLISH_DISCONNECT}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onYtConnect}
                  disabled={ytConnecting || ytStatus === 'connecting'}
                >
                  {ytConnecting ? YT_STATUS_LABEL.connecting : PUBLISH_YT_CONNECT}
                </button>
              )}
            </div>

            {hasMedia && !isVideo && (
              <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--error)' }}>
                {PUBLISH_YT_VIDEO_ONLY}
              </p>
            )}

            {ytStatus === 'connected' && (
              <>
                <div style={{ marginBottom: 12 }}>
                  <div className="field-label">{PUBLISH_YT_TITLE_LABEL}</div>
                  <input
                    type="text"
                    className="text-input"
                    value={ytTitle}
                    placeholder={PUBLISH_YT_TITLE_PLACEHOLDER}
                    onChange={(e) => onYtTitleChange(e.target.value)}
                    aria-label={PUBLISH_YT_TITLE_LABEL}
                  />
                </div>

                <fieldset style={{ border: 'none', margin: '0 0 12px', padding: 0 }}>
                  <legend className="field-label" style={{ padding: 0 }}>
                    {PUBLISH_MODE_LABEL}
                  </legend>
                  <div className="t-body" style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="radio"
                        name="yt-publish-mode"
                        checked={mode === 'now'}
                        onChange={() => onModeChange('now')}
                      />
                      {PUBLISH_YT_MODE_NOW}
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="radio"
                        name="yt-publish-mode"
                        checked={mode === 'schedule'}
                        onChange={() => onModeChange('schedule')}
                      />
                      {PUBLISH_YT_MODE_SCHEDULE}
                    </label>
                  </div>
                </fieldset>

                {mode === 'now' ? (
                  <div style={{ marginBottom: 12 }}>
                    <div className="field-label">{PUBLISH_YT_PRIVACY_LABEL}</div>
                    <select
                      className="text-input"
                      value={ytPrivacy}
                      onChange={(e) => onYtPrivacyChange(e.target.value as PrivacyStatus)}
                      aria-label={PUBLISH_YT_PRIVACY_LABEL}
                    >
                      <option value="private">{PUBLISH_YT_PRIVACY_LABELS.private}</option>
                      <option value="unlisted">{PUBLISH_YT_PRIVACY_LABELS.unlisted}</option>
                      <option value="public">{PUBLISH_YT_PRIVACY_LABELS.public}</option>
                    </select>
                  </div>
                ) : (
                  <div style={{ marginBottom: 12 }}>
                    <div className="field-label">{PUBLISH_YT_SCHEDULE_LABEL}</div>
                    <input
                      type="datetime-local"
                      className="text-input"
                      value={scheduleValue}
                      onChange={(e) => onScheduleValueChange(e.target.value)}
                      aria-label={PUBLISH_YT_SCHEDULE_LABEL}
                    />
                  </div>
                )}

                <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
                  {PUBLISH_YT_AUDIT_NOTE}
                </p>
              </>
            )}
          </>
        ))}

      {platform === 'instagram' &&
        (igDisabled ? (
          <p className="t-body" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
            {PUBLISH_IG_DEMO_NOTE}
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <span className={statusPillClass(fbStatus)}>{FB_STATUS_LABEL[fbStatus]}</span>
              {fbStatus === 'connected' || fbStatus === 'error' ? (
                <button type="button" className="btn btn-ghost" onClick={onFbDisconnect} disabled={busy}>
                  {PUBLISH_DISCONNECT}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onFbConnect}
                  disabled={fbConnecting || fbStatus === 'connecting'}
                >
                  {fbConnecting ? FB_STATUS_LABEL.connecting : PUBLISH_CONNECT}
                </button>
              )}
            </div>

            {fbStatus === 'connected' && (
              <div style={{ marginBottom: 12 }}>
                <div className="field-label">{PUBLISH_PAGE_LABEL}</div>
                <select
                  className="text-input"
                  value={selectedPageId ?? ''}
                  onChange={(e) => onSelectPage(e.target.value)}
                  aria-label={PUBLISH_PAGE_LABEL}
                >
                  {pages.map((page) => (
                    <option key={page.pageId} value={page.pageId}>
                      {page.igAccount
                        ? `${page.pageName} → @${page.igAccount.username ?? page.igAccount.id}`
                        : `${page.pageName}(未綁定 IG)`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {fbStatus === 'connected' && !selectedPage?.igAccount && (
              <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--error)' }}>
                {PUBLISH_IG_NO_ACCOUNT_NOTE}
              </p>
            )}

            {igFileCheck && !igFileCheck.ok && (
              <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--error)' }}>
                {igFileCheck.reason}
              </p>
            )}

            {igCaptionTooLong && (
              <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--error)' }}>
                {`說明已達 ${captionLen} 字,超過 Instagram ${IG_CAPTION_MAX} 字上限`}
              </p>
            )}

            <p className="t-sub" style={{ margin: '0 0 8px', color: 'var(--text-sub)' }}>
              {PUBLISH_IG_IMMEDIATE_NOTE}
            </p>
            <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
              {PUBLISH_STAGING_PRIVACY_NOTE}
            </p>
          </>
        ))}

      {platform === 'threads' &&
        (thDisabled ? (
          <p className="t-body" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
            {PUBLISH_TH_DEMO_NOTE}
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <span className={statusPillClass(thStatus)}>{TH_STATUS_LABEL[thStatus]}</span>
              {thStatus === 'connected' ? (
                <button type="button" className="btn btn-ghost" onClick={onThDisconnect} disabled={busy}>
                  {PUBLISH_DISCONNECT}
                </button>
              ) : thStatus !== 'unconfigured' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onThConnect}
                  disabled={busy || thStatus === 'checking'}
                >
                  {PUBLISH_TH_CONNECT}
                </button>
              ) : null}
            </div>

            {thStatus === 'unconfigured' && (
              <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
                {PUBLISH_TH_UNCONFIGURED_NOTE}
              </p>
            )}

            {thFileCheck && !thFileCheck.ok && (
              <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--error)' }}>
                {thFileCheck.reason}
              </p>
            )}

            <p
              className="t-sub t-num"
              style={{
                margin: '0 0 8px',
                color: thCaptionTooLong ? 'var(--error)' : 'var(--text-sub)',
              }}
            >
              {`說明字數:${captionLen} / ${THREADS_CAPTION_MAX}`}
            </p>
            <p className="t-sub" style={{ margin: '0 0 8px', color: 'var(--text-sub)' }}>
              {PUBLISH_TH_IMMEDIATE_NOTE}
            </p>
            <p className="t-sub" style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>
              {PUBLISH_STAGING_PRIVACY_NOTE}
            </p>
          </>
        ))}

      {activeUploading && (
        <div style={{ marginBottom: 12 }}>
          <div className="t-sub t-num" style={{ color: 'var(--text-sub)', marginBottom: 4 }}>
            {activeStage ? PUBLISH_STAGE_LABEL[activeStage] : PUBLISH_UPLOADING}
            {activeProgress != null ? ` ${Math.round(activeProgress * 100)}%` : ''}
          </div>
          {activeProgress != null && (
            <div
              style={{
                height: 6,
                borderRadius: 3,
                background: 'var(--border-3)',
                overflow: 'hidden',
              }}
              role="progressbar"
              aria-valuenow={Math.round(activeProgress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                style={{
                  width: `${Math.round(activeProgress * 100)}%`,
                  height: '100%',
                  background: 'var(--brand-fill)',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>
          )}
        </div>
      )}

      {activeErrorText && (
        <p role="alert" className="t-body" style={{ margin: '0 0 12px', color: 'var(--error)' }}>
          {activeErrorText}
        </p>
      )}

      {platform === 'facebook' && (
        <button
          type="button"
          className="btn btn-accent"
          onClick={onFbPublish}
          disabled={!canFbPublish}
        >
          {mode === 'schedule' ? PUBLISH_BUTTON_SCHEDULE : PUBLISH_BUTTON_NOW}
        </button>
      )}
      {platform === 'youtube' && (
        <button
          type="button"
          className="btn btn-accent"
          onClick={onYtUpload}
          disabled={!canYtUpload}
        >
          {mode === 'schedule' ? PUBLISH_YT_BUTTON_SCHEDULE : PUBLISH_YT_BUTTON_NOW}
        </button>
      )}
      {platform === 'instagram' && (
        <button
          type="button"
          className="btn btn-accent"
          onClick={onIgPublish}
          disabled={!canIgPublish}
        >
          {PUBLISH_IG_BUTTON_NOW}
        </button>
      )}
      {platform === 'threads' && (
        <button
          type="button"
          className="btn btn-accent"
          onClick={onThPublish}
          disabled={!canThPublish}
        >
          {PUBLISH_TH_BUTTON_NOW}
        </button>
      )}
    </section>
  );
}
