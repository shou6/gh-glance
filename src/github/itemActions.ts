import type { GraphQLRequest } from './queries';

/** 詳細パネルからできる操作 */
export type ItemAction =
  | 'comment'
  | 'reviewComment'
  | 'approve'
  | 'requestChanges'
  | 'merge'
  | 'squash'
  | 'rebase'
  | 'close'
  | 'reopen';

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

/** 選び直して変える項目 */
export type EditField = 'labels' | 'assignees' | 'reviewers';

export function buildEditArgs(
  _target: ActionTarget,
  _field: EditField,
  _current: string[],
  _selected: string[]
): string[] | undefined {
  throw new Error('not implemented');
}

export function buildTitleArgs(
  _target: ActionTarget,
  _current: string,
  _title: string
): string[] | undefined {
  throw new Error('not implemented');
}

export function buildDraftArgs(_target: ActionTarget, _toDraft: boolean): string[] | undefined {
  throw new Error('not implemented');
}

export function buildThreadReplyRequest(_threadId: string, _body: string): GraphQLRequest {
  throw new Error('not implemented');
}

export function buildResolveThreadRequest(_threadId: string): GraphQLRequest {
  throw new Error('not implemented');
}
