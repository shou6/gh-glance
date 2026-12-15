/** GitHub のリポジトリ（ホストと owner/name、どちらも小文字） */
export interface RepoRef {
  host: string;
  nameWithOwner: string;
}

function repoRef(host: string, path: string): RepoRef | undefined {
  const parts = path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/');
  if (host === '' || parts.length !== 2 || parts.some((part) => part === '')) {
    return undefined;
  }
  return { host: host.toLowerCase(), nameWithOwner: parts.join('/').toLowerCase() };
}

function parseRemoteUrl(url: string): RepoRef | undefined {
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(url);
  if (scp !== null) {
    return repoRef(scp[1], scp[2]);
  }
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(parsed.protocol)) {
      return undefined;
    }
    return repoRef(parsed.hostname, parsed.pathname);
  } catch {
    return undefined;
  }
}

/** `git remote -v` の出力から、GitHub らしいリポジトリを重複なしで読む */
export function parseGitRemotes(stdout: string): RepoRef[] {
  const refs: RepoRef[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const url = line.split(/\s+/)[1];
    const ref = url === undefined ? undefined : parseRemoteUrl(url);
    if (
      ref !== undefined &&
      !refs.some((r) => r.host === ref.host && r.nameWithOwner === ref.nameWithOwner)
    ) {
      refs.push(ref);
    }
  }
  return refs;
}

/** Issue や PR の URL から、そのリポジトリを読む */
export function repoFromItemUrl(url: string): RepoRef | undefined {
  try {
    const parsed = new URL(url);
    const match = /^\/([^/]+)\/([^/]+)\/(?:pull|issues)\/\d+/.exec(parsed.pathname);
    return match === null ? undefined : repoRef(parsed.hostname, match[1] + '/' + match[2]);
  } catch {
    return undefined;
  }
}

/** repo を remote に持つフォルダー */
export function matchFolders<T>(folders: { folder: T; remotes: RepoRef[] }[], repo: RepoRef): T[] {
  const host = repo.host.toLowerCase();
  const name = repo.nameWithOwner.toLowerCase();
  return folders
    .filter((f) => f.remotes.some((r) => r.host === host && r.nameWithOwner === name))
    .map((f) => f.folder);
}
