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
    case 'reviewComment':
      return isPr && hasBody
        ? ['pr', 'review', target.url, '--comment', '--body', body]
        : undefined;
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

const EDIT_FLAGS: Record<EditField, string> = {
  labels: 'label',
  assignees: 'assignee',
  reviewers: 'reviewer',
};

/** 今の値と選び直した値の差を、gh issue edit / gh pr edit の引数にする。変わらない時は undefined */
export function buildEditArgs(
  target: ActionTarget,
  field: EditField,
  current: string[],
  selected: string[]
): string[] | undefined {
  if (field === 'reviewers' && target.kind !== 'pullRequest') {
    return undefined;
  }
  const flag = EDIT_FLAGS[field];
  const added = selected.filter((value) => !current.includes(value));
  const removed = current.filter((value) => !selected.includes(value));
  if (added.length === 0 && removed.length === 0) {
    return undefined;
  }
  return [
    target.kind === 'issue' ? 'issue' : 'pr',
    'edit',
    target.url,
    ...added.flatMap((value) => ['--add-' + flag, value]),
    ...removed.flatMap((value) => ['--remove-' + flag, value]),
  ];
}

/** タイトルを変える引数。空か同じ時は undefined */
export function buildTitleArgs(
  target: ActionTarget,
  current: string,
  title: string
): string[] | undefined {
  const trimmed = title.trim();
  if (trimmed === '' || trimmed === current.trim()) {
    return undefined;
  }
  return [target.kind === 'issue' ? 'issue' : 'pr', 'edit', target.url, '--title', trimmed];
}

/** PR をドラフトに戻す（toDraft）か、レビュー可能にする引数 */
export function buildDraftArgs(target: ActionTarget, toDraft: boolean): string[] | undefined {
  if (target.kind !== 'pullRequest') {
    return undefined;
  }
  return ['pr', 'ready', target.url, ...(toDraft ? ['--undo'] : [])];
}

/** レビューのスレッドに返信する mutation。ID と本文は変数で渡す */
export function buildThreadReplyRequest(threadId: string, body: string): GraphQLRequest {
  return {
    query: `mutation($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) { comment { id } }
}`,
    variables: { threadId, body },
  };
}

/** レビューのスレッドを解決済みにする mutation */
export function buildResolveThreadRequest(threadId: string): GraphQLRequest {
  return {
    query: `mutation($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) { thread { id } }
}`,
    variables: { threadId },
  };
}
