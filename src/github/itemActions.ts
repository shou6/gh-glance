/** 詳細パネルからできる操作 */
export type ItemAction =
  'comment' | 'approve' | 'requestChanges' | 'merge' | 'squash' | 'rebase' | 'close' | 'reopen';

/** 操作の対象 */
export interface ActionTarget {
  kind: 'issue' | 'pullRequest';
  url: string;
}

/** 操作を行う gh の引数。行えない組み合わせ（Issue のマージ、本文が要るのに空など）は undefined */
export function buildActionArgs(
  action: ItemAction,
  target: ActionTarget,
  body: string
): string[] | undefined {
  const command = target.kind === 'issue' ? 'issue' : 'pr';
  const isPr = target.kind === 'pullRequest';
  const hasBody = body.trim() !== '';
  switch (action) {
    case 'comment':
      return hasBody ? [command, 'comment', target.url, '--body', body] : undefined;
    case 'approve':
      return isPr
        ? ['pr', 'review', target.url, '--approve', ...(hasBody ? ['--body', body] : [])]
        : undefined;
    case 'requestChanges':
      return isPr && hasBody
        ? ['pr', 'review', target.url, '--request-changes', '--body', body]
        : undefined;
    case 'merge':
    case 'squash':
    case 'rebase':
      return isPr ? ['pr', 'merge', target.url, '--' + action] : undefined;
    case 'close':
    case 'reopen':
      return [command, action, target.url];
  }
}
