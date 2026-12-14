/**
 * 版面殼層(U1:側欄四頁籤,docs/IA-PLAN.md IA-D1/D2,結構複製文管庫):
 * 🏠媒管 Dashboard / 🎬編發器 Media / 📅發佈史 History / 🗂️媒庫 Library。
 * 編輯器狀態(file/previewUrl/caption/platform/mode/scheduleValue/ytTitle/ytPrivacy)刻意留在 App 層——
 * 切頁籤不遺失選好的檔案與說明、上傳中切頁不中斷(IA-PLAN §3.3);狀態量小,不加全域 store。
 * activeTab 由 hash 初始化並聆聽 hashchange(#media 等深連結,IA-PLAN §3.2;
 * #handoff=文管庫「送至媒管庫」後開站的入口,落媒庫收件匣)。
 * 收件匣(U3)狀態也在 App 層:側欄徽章與媒庫頁共用;文管庫分頁送出時經 storage 事件即時更新。
 * 媒體檔僅存瀏覽器記憶體(預覽用 URL.createObjectURL,替換/卸載即 revoke);
 * localStorage 僅存發佈歷史 metadata 與媒庫說明素材(皆純文字)。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Dashboard from './components/Dashboard';
import HistoryPage from './components/History';
import LibraryPage from './components/Library';
import MediaPicker from './components/MediaPicker';
import PublishPanel from './components/PublishPanel';
import Sidebar from './components/Sidebar';
import {
  FB_ERROR_COPY,
  FOOTER_NOTE,
  FOOTER_PLAN_TEXT,
  FOOTER_PLAN_URL,
  LIB_TEMPLATE_APPLIED_NOTICE,
  NOTICE_HISTORY_NOT_SAVED,
  NOTICE_IG_PUBLISHED,
  NOTICE_PUBLISHED,
  NOTICE_SCHEDULED,
  NOTICE_TH_PUBLISHED,
  NOTICE_YT_SCHEDULED,
  NOTICE_YT_UPLOADED,
  TAB_LABELS,
  YT_ERROR_COPY,
} from './constants';
import { useFacebook } from './hooks/useFacebook';
import { useThreadsMedia } from './hooks/useThreadsMedia';
import { useYoutube } from './hooks/useYoutube';
import { HANDOFF_KEY } from './services/family/config';
import { publishOwnFeed } from './services/family/feed';
import { loadInbox, type HandoffItem } from './services/family/handoff';
import { addRecord, clearHistory, loadHistory } from './services/history';
import type { PublishRecord } from './services/history';
import { YoutubeError } from './services/youtube/errors';
import {
  defaultYoutubeTitle,
  resolveYoutubePlan,
  type PrivacyStatus,
} from './services/youtube/video';
import type { PublishMode, PublishPlatform, TabKey } from './types';
import { detectMediaKind } from './utils/mediaKind';
import { formatDateTime } from './utils/format';

const TAB_KEYS: readonly TabKey[] = ['dashboard', 'media', 'history', 'library'];

/**
 * hash → 頁籤(未知 hash 落 Dashboard;#media 深連結直達編發器;允許附帶 ?threads=... 參數)。
 * #handoff 是與文管庫的契約入口(其 PEER_HANDOFF_URL),對應媒庫收件匣。
 */
function tabFromHash(): TabKey {
  const hash = window.location.hash.replace(/^#/, '').split('?')[0] ?? '';
  if (hash === 'handoff') return 'library';
  return (TAB_KEYS as readonly string[]).includes(hash) ? (hash as TabKey) : 'dashboard';
}

export default function App() {
  const fb = useFacebook();
  const yt = useYoutube();
  const th = useThreadsMedia();

  const [tab, setTab] = useState<TabKey>(() => tabFromHash());
  const [platform, setPlatform] = useState<PublishPlatform>('facebook');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [mode, setMode] = useState<PublishMode>('now');
  const [scheduleValue, setScheduleValue] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [ytPrivacy, setYtPrivacy] = useState<PrivacyStatus>('private');
  const [ytPlanError, setYtPlanError] = useState<string | null>(null);
  const [records, setRecords] = useState<PublishRecord[]>(() => loadHistory());
  const [inbox, setInbox] = useState<HandoffItem[]>(() => loadInbox());
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);

  // hash 深連結:外部(文管庫家族卡、書籤)以 #media 等開啟時切到對應頁籤
  useEffect(() => {
    const onHashChange = () => {
      setTab(tabFromHash());
      setInbox(loadInbox());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // 收件匣即時更新:storage 事件只在「其他分頁」寫入時觸發——正是文管庫分頁按送出的情境;
  // key=null 表示對方整個 clear()。回到本分頁(focus)時再讀一次作備援。
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === HANDOFF_KEY || e.key === null) setInbox(loadInbox());
    };
    const onFocus = () => setInbox(loadInbox());
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // U4:只寫自己那把排程摘要鍵。發佈歷史變動(含開站)即更新;對方開站時才讀,不必即時推送
  useEffect(() => {
    publishOwnFeed(records);
  }, [records]);

  // 卸載時釋放預覽 URL
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const showNotice = (text: string) => {
    setNotice(text);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000);
  };

  // 切頁籤:replaceState 更新 hash——不塞爆返回歷史,也不觸發自身的 hashchange 監聽
  const gotoTab = useCallback((next: TabKey) => {
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
  }, []);

  const pickFile = (picked: File) => {
    setNotice(null);
    setYtPlanError(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    const kind = detectMediaKind(picked.type, picked.name);
    setPreviewUrl(kind === 'image' || kind === 'video' ? URL.createObjectURL(picked) : null);
  };

  const removeFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setYtPlanError(null);
  };

  const mediaKind = file ? detectMediaKind(file.type, file.name) : null;

  const scheduleAtMs =
    mode === 'schedule' && scheduleValue ? new Date(scheduleValue).getTime() : null;

  const handleFbPublish = async () => {
    if (!file) return;
    let outcome: Awaited<ReturnType<typeof fb.publish>>;
    try {
      outcome = await fb.publish({ file, caption, scheduledAtMs: scheduleAtMs });
    } catch {
      // 錯誤已由 hook 寫入 fb.error,面板顯示對應文案
      return;
    }
    // 以下為發佈成功後的記帳——不在 try 內:任何記帳問題都不得遮蔽「已發佈」結果
    // (曾經的缺陷:歷史寫入配額滿拋錯被上方 catch 吞掉,畫面無反應→使用者重按→重複發佈)
    const record: PublishRecord = {
      id: crypto.randomUUID(),
      platform: 'facebook',
      mode,
      mediaName: file.name,
      mediaKind: outcome.kind,
      mediaSize: file.size,
      caption,
      createdAt: Date.now(),
      scheduledFor: mode === 'schedule' ? scheduleAtMs : null,
      postId: outcome.postId ?? outcome.videoId ?? outcome.photoId ?? null,
    };
    const { records: nextRecords, saveFailed } = addRecord(record);
    setRecords(nextRecords);
    const doneText =
      mode === 'schedule' ? `${NOTICE_SCHEDULED}:${formatDateTime(scheduleAtMs)}` : NOTICE_PUBLISHED;
    showNotice(saveFailed ? `${doneText}${NOTICE_HISTORY_NOT_SAVED}` : doneText);
    removeFile();
    setCaption('');
    setMode('now');
    setScheduleValue('');
  };

  const handleIgPublish = async () => {
    if (!file) return;
    let outcome: Awaited<ReturnType<typeof fb.publishInstagram>>;
    try {
      outcome = await fb.publishInstagram({ file, caption });
    } catch {
      return;
    }
    const record: PublishRecord = {
      id: crypto.randomUUID(),
      platform: 'instagram',
      mode: 'now',
      mediaName: file.name,
      mediaKind: outcome.kind,
      mediaSize: file.size,
      caption,
      createdAt: Date.now(),
      scheduledFor: null,
      postId: outcome.mediaId,
    };
    const { records: nextRecords, saveFailed } = addRecord(record);
    setRecords(nextRecords);
    const doneText = NOTICE_IG_PUBLISHED(outcome.mediaId);
    showNotice(saveFailed ? `${doneText}${NOTICE_HISTORY_NOT_SAVED}` : doneText);
    removeFile();
    setCaption('');
  };

  const handleThreadsPublish = async () => {
    if (!file) return;
    let outcome: Awaited<ReturnType<typeof th.publish>>;
    try {
      outcome = await th.publish({ file, caption });
    } catch {
      return;
    }
    const record: PublishRecord = {
      id: crypto.randomUUID(),
      platform: 'threads',
      mode: 'now',
      mediaName: file.name,
      mediaKind: outcome.kind,
      mediaSize: file.size,
      caption,
      createdAt: Date.now(),
      scheduledFor: null,
      postId: outcome.postId,
    };
    const { records: nextRecords, saveFailed } = addRecord(record);
    setRecords(nextRecords);
    const doneText = NOTICE_TH_PUBLISHED(outcome.postId);
    showNotice(saveFailed ? `${doneText}${NOTICE_HISTORY_NOT_SAVED}` : doneText);
    removeFile();
    setCaption('');
  };

  const handleYtUpload = async () => {
    if (!file) return;
    setYtPlanError(null);
    let plan: ReturnType<typeof resolveYoutubePlan>;
    try {
      plan = resolveYoutubePlan(mode, ytPrivacy, scheduleValue);
    } catch (err) {
      if (err instanceof YoutubeError) {
        setYtPlanError(YT_ERROR_COPY[err.code]);
      } else {
        setYtPlanError(YT_ERROR_COPY.invalid_request);
      }
      return;
    }

    const title = ytTitle.trim() || defaultYoutubeTitle(file.name, caption);
    let videoId: string;
    try {
      videoId = await yt.upload({
        file,
        title,
        description: caption,
        privacyStatus: plan.privacyStatus,
        publishAt: plan.mode === 'schedule' ? plan.publishAt : undefined,
      });
    } catch {
      // 錯誤已由 hook 寫入 yt.error,面板顯示對應文案
      return;
    }

    // 上傳成功後的記帳——同 FB,絕不放在 try 內避免遮蔽成功結果
    const scheduledFor = plan.mode === 'schedule' ? plan.scheduledAtMs : null;
    const record: PublishRecord = {
      id: crypto.randomUUID(),
      platform: 'youtube',
      mode: plan.mode,
      mediaName: file.name,
      mediaKind: 'video',
      mediaSize: file.size,
      caption: caption.trim() || title,
      createdAt: Date.now(),
      scheduledFor,
      postId: videoId,
    };
    const { records: nextRecords, saveFailed } = addRecord(record);
    setRecords(nextRecords);
    const doneText =
      plan.mode === 'schedule'
        ? NOTICE_YT_SCHEDULED(formatDateTime(scheduledFor), videoId)
        : NOTICE_YT_UPLOADED(videoId);
    showNotice(saveFailed ? `${doneText}${NOTICE_HISTORY_NOT_SAVED}` : doneText);
    removeFile();
    setCaption('');
    setYtTitle('');
    setMode('now');
    setScheduleValue('');
  };

  // 媒庫套用素材/收件匣文案:附加到現有說明之後(不覆蓋已寫內容),並帶往編發器
  const applyToCaption = (text: string, noticeText: string = LIB_TEMPLATE_APPLIED_NOTICE) => {
    setCaption((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
    gotoTab('media');
    showNotice(noticeText);
  };

  const fbErrorText = fb.error
    ? fb.error.code === 'api'
      ? `${FB_ERROR_COPY.api}:${fb.error.message}`
      : FB_ERROR_COPY[fb.error.code]
    : null;

  const ytErrorText = ytPlanError ?? (yt.error ? YT_ERROR_COPY[yt.error.code] : null);

  const selectedPage = fb.pages.find((p) => p.pageId === fb.selectedPageId) ?? null;

  return (
    <div style={{ display: 'flex', height: '100vh', width: '100%', background: 'var(--bg)', overflow: 'hidden' }}>
      <Sidebar activeTab={tab} onTabChange={gotoTab} badges={{ library: inbox.length }} />
      <main className="app-main" style={{ flex: 1, overflowY: 'auto', position: 'relative' }}>
        {tab === 'dashboard' && (
          <Dashboard
            records={records}
            fbStatus={fb.status}
            ytStatus={yt.status}
            thStatus={th.status}
            pageName={selectedPage?.pageName ?? null}
            igUsername={selectedPage?.igAccount?.username ?? null}
            onStart={() => gotoTab('media')}
          />
        )}

        {tab === 'media' && (
          <div style={{ maxWidth: 1080, display: 'flex', flexDirection: 'column', gap: 20 }}>
            <header>
              <h1 className="t-page-title" style={{ margin: 0 }}>
                {TAB_LABELS.media}
              </h1>
            </header>
            {/* 兩欄:左=媒體附件+說明/右=連線+排程+發佈;≤1024px 由 .draft-layout 斷點疊成單欄(IA-D2) */}
            <div className="draft-layout" style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: 1.5, minWidth: 0 }}>
                <MediaPicker
                  file={file}
                  previewUrl={previewUrl}
                  onPick={pickFile}
                  onRemove={removeFile}
                  caption={caption}
                  onCaptionChange={setCaption}
                  onNotice={showNotice}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: 1, minWidth: 300 }}>
                <PublishPanel
                  platform={platform}
                  onPlatformChange={(next) => {
                    setPlatform(next);
                    setYtPlanError(null);
                  }}
                  fbStatus={fb.status}
                  fbErrorText={fbErrorText}
                  pages={fb.pages}
                  selectedPageId={fb.selectedPageId}
                  onSelectPage={fb.selectPage}
                  fbConnecting={fb.connecting}
                  fbPublishing={fb.publishing}
                  fbProgress={fb.progress}
                  igStage={fb.igStage}
                  onFbConnect={fb.connect}
                  onFbDisconnect={fb.disconnect}
                  onFbPublish={handleFbPublish}
                  onIgPublish={handleIgPublish}
                  ytStatus={yt.status}
                  ytErrorText={ytErrorText}
                  ytConnecting={yt.connecting}
                  ytUploading={yt.uploading}
                  ytProgress={yt.progress}
                  ytTitle={ytTitle}
                  onYtTitleChange={setYtTitle}
                  ytPrivacy={ytPrivacy}
                  onYtPrivacyChange={setYtPrivacy}
                  onYtConnect={yt.connect}
                  onYtDisconnect={yt.disconnect}
                  onYtUpload={handleYtUpload}
                  thStatus={th.status}
                  thErrorText={th.errorText}
                  thPublishing={th.publishing}
                  thStage={th.stage}
                  onThConnect={th.connect}
                  onThDisconnect={th.disconnect}
                  onThPublish={handleThreadsPublish}
                  file={file}
                  caption={caption}
                  mediaKind={mediaKind}
                  mode={mode}
                  onModeChange={(next) => {
                    setMode(next);
                    setYtPlanError(null);
                  }}
                  scheduleValue={scheduleValue}
                  onScheduleValueChange={(v) => {
                    setScheduleValue(v);
                    setYtPlanError(null);
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {tab === 'history' && (
          <HistoryPage
            records={records}
            onClear={() => {
              clearHistory();
              setRecords([]);
            }}
          />
        )}

        {tab === 'library' && (
          <LibraryPage
            caption={caption}
            onApply={applyToCaption}
            onNotice={showNotice}
            inbox={inbox}
            onInboxChange={setInbox}
          />
        )}

        <footer className="t-note" style={{ textAlign: 'center', padding: '28px 0 8px' }}>
          <div>{FOOTER_NOTE}</div>
          <a href={FOOTER_PLAN_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--brand)' }}>
            {FOOTER_PLAN_TEXT}
          </a>
        </footer>
      </main>

      {notice && (
        <div className="toast" role="status" aria-live="polite">
          {notice}
        </div>
      )}
    </div>
  );
}
