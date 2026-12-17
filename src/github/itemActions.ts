import type { GraphQLRequest } from './queries';
import type { DiffSide } from './prDiff';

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

/** まだ送っていない、行へのコメント。送るまでは詳細パネルが持つ */
export interface PendingComment {
  /** パネルの中で見分ける番号 */
  id: number;
  path: string;
  side: DiffSide;
  line: number;
  body: string;
}

/** レビューを送る時の GitHub のイベント */
export type ReviewEvent = 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';

export function reviewEvent(action: 'reviewComment' | 'approve' | 'requestChanges'): ReviewEvent {
  switch (action) {
    case 'reviewComment':
      return 'COMMENT';
    case 'approve':
      return 'APPROVE';
    case 'requestChanges':
      return 'REQUEST_CHANGES';
  }
}

/** 保留中のレビューを作る mutation。行へのコメントは、このレビューに 1 つずつ足す */
export function buildStartReviewRequest(pullRequestId: string): GraphQLRequest {
  return {
    query: `mutation($pullRequestId: ID!) {
  addPullRequestReview(input: { pullRequestId: $pullRequestId }) { pullRequestReview { id } }
}`,
    variables: { pullRequestId },
  };
}

/** 保留中のレビューに行へのコメントを足す mutation。値はすべて変数で渡す */
export function buildReviewThreadRequest(
  reviewId: string,
  comment: PendingComment
): GraphQLRequest {
  return {
    query: `mutation($reviewId: ID!, $path: String!, $line: Int!, $side: DiffSide!, $body: String!) {
  addPullRequestReviewThread(input: { pullRequestReviewId: $reviewId, path: $path, line: $line, side: $side, body: $body }) { thread { id } }
}`,
    variables: {
      reviewId,
      path: comment.path,
      line: comment.line,
      side: comment.side,
      body: comment.body,
    },
  };
}

/** 保留中のレビューを送る mutation */
export function buildSubmitReviewRequest(
  reviewId: string,
  event: ReviewEvent,
  body: string
): GraphQLRequest {
  return {
    query: `mutation($reviewId: ID!, $event: PullRequestReviewEvent!, $body: String) {
  submitPullRequestReview(input: { pullRequestReviewId: $reviewId, event: $event, body: $body }) { pullRequestReview { id } }
}`,
    variables: { reviewId, event, body },
  };
}

/** 送れなかった保留中のレビューを消す mutation */
export function buildDeleteReviewRequest(reviewId: string): GraphQLRequest {
  return {
    query: `mutation($reviewId: ID!) {
  deletePullRequestReview(input: { pullRequestReviewId: $reviewId }) { pullRequestReview { id } }
}`,
    variables: { reviewId },
  };
}
