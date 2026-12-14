/**
 * 瀏覽器安裝識別碼(僅用於向 Worker 索引該瀏覽器的 Threads 加密 token,不含個資)。
 */

const INSTALL_ID_STORAGE_KEY = 'media-message:install-id';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `inst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getInstallId(): string {
  try {
    const existing = localStorage.getItem(INSTALL_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = generateId();
    localStorage.setItem(INSTALL_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateId();
  }
}
