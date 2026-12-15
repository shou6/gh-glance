/** 設定値の検査。vscode に依存しないので単体テストできる */

const DEFAULT_REFRESH_MINUTES = 5;
const DEFAULT_MAX_ITEMS = 30;

/** 接続先のホスト名。未設定なら github.com */
export function normalizeHosts(value: unknown): string[] {
  const hosts = (Array.isArray(value) ? value : [])
    .filter((host): host is string => typeof host === 'string')
    .map((host) =>
      host
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '')
        .toLowerCase()
    )
    .filter((host) => host !== '');
  const unique = [...new Set(hosts)];
  return unique.length > 0 ? unique : ['github.com'];
}

/** 自動更新の間隔（分）。0 は自動更新しない */
export function normalizeRefreshMinutes(value: unknown): number {
  if (value === 0) {
    return 0;
  }
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? value
    : DEFAULT_REFRESH_MINUTES;
}

/** 一覧ごとの件数。GitHub の検索は 1 回 100 件まで */
export function normalizeMaxItems(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_MAX_ITEMS;
  }
  return Math.min(100, Math.max(1, Math.floor(value)));
}
