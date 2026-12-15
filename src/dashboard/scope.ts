import type { RepoRef } from '../git/remotes';

/** 一覧の範囲。workspace は開いているフォルダーのリポジトリだけ、all はすべて */
export type ScopeMode = 'workspace' | 'all';

/** 保存した範囲を読む。読めない値は既定の workspace にする */
export function normalizeScopeMode(value: unknown): ScopeMode {
  return value === 'all' ? 'all' : 'workspace';
}

/**
 * ホストごとに、一覧を絞るリポジトリ（owner/name）を決める。
 * undefined の時は絞らない（すべてを選んだ時と、絞る相手のリポジトリが無い時）。
 * Map に無いホストは、開いているリポジトリが無いので一覧に出さない
 */
export function resolveScope(
  mode: ScopeMode,
  repos: RepoRef[],
  hosts: string[]
): Map<string, string[]> | undefined {
  if (mode === 'all') {
    return undefined;
  }
  const scope = new Map<string, string[]>();
  for (const host of hosts) {
    const names = repos.filter((repo) => repo.host === host).map((repo) => repo.nameWithOwner);
    if (names.length > 0) {
      scope.set(host, [...new Set(names)]);
    }
  }
  return scope.size > 0 ? scope : undefined;
}

/** 絞り込み先のリポジトリがちょうど 1 つか。1 つなら一覧の行からリポジトリ名を省ける */
export function isSingleRepository(scope: Map<string, string[]> | undefined): boolean {
  return scope !== undefined && [...scope.values()].flat().length === 1;
}

/** 検索に足す repo: の条件。複数並べると、いずれかに一致するものを探す */
export function repoQualifiers(repos: string[]): string {
  return repos.map((repo) => 'repo:' + repo).join(' ');
}
