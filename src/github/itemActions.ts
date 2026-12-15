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
  _action: ItemAction,
  _target: ActionTarget,
  _body: string
): string[] | undefined {
  throw new Error('not implemented');
}
