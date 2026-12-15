import type { RepoRef } from '../git/remotes';

/** 一覧の範囲。workspace は開いているフォルダーのリポジトリだけ、all はすべて */
export type ScopeMode = 'workspace' | 'all';

export function normalizeScopeMode(_value: unknown): ScopeMode {
  throw new Error('not implemented');
}

export function resolveScope(
  _mode: ScopeMode,
  _repos: RepoRef[],
  _hosts: string[]
): Map<string, string[]> | undefined {
  throw new Error('not implemented');
}

export function repoQualifiers(_repos: string[]): string {
  throw new Error('not implemented');
}
