import type {
  CategoryId,
  CategoryResult,
  CheckState,
  ReviewDecision,
  ReviewState,
  WorkItem,
} from '../github/model';
import type { ChangeEvent } from '../notify/diff';

/** vscode.l10n.t と同じ形の翻訳関数。テストでは翻訳しない関数に差し替える */
export type Translate = (message: string, ...args: (string | number)[]) => string;

/** 一覧の名前 */
export function categoryLabel(t: Translate, id: CategoryId): string {
  switch (id) {
    case 'reviewRequests':
      return t('Review Requests');
    case 'createdPullRequests':
      return t('My Pull Requests');
    case 'assignedPullRequests':
      return t('Assigned Pull Requests');
    case 'reviewedPullRequests':
      return t('Reviewed Pull Requests');
    case 'mentionedPullRequests':
      return t('Mentioned Pull Requests');
    case 'createdIssues':
      return t('My Issues');
    case 'assignedIssues':
      return t('Assigned Issues');
    case 'mentionedIssues':
      return t('Mentioned Issues');
  }
}

function isIssueCategory(id: CategoryId): boolean {
  return id === 'createdIssues' || id === 'assignedIssues' || id === 'mentionedIssues';
}

/** 一覧を開いて出すか。Issue は古いものが溜まりやすいので、既定で閉じる */
export function categoryExpanded(id: CategoryId): boolean {
  return !isIssueCategory(id);
}

/** 自分の PR の分類。変更の要求、コメント、CI の失敗、競合は、どれも自分の対応を待っているのでまとめる */
export type ReviewGroupId = 'needsAction' | 'waiting' | 'approved' | 'noReviewer';

/**
 * CI の失敗と競合は、レビュー待ちや承認済みでも作者が直すまで進まないので、対応が必要に入れる。
 * ドラフトは作業の途中なので、レビューが付いた時だけにする
 */
function reviewGroupOf(item: WorkItem): ReviewGroupId {
  if (!item.isDraft && (isFailing(item.checkState) || item.mergeable === 'CONFLICTING')) {
    return 'needsAction';
  }
  switch (item.reviewState) {
    case 'changesRequested':
    case 'commented':
      return 'needsAction';
    case 'waiting':
    case 'approved':
      return item.reviewState;
    default:
      return 'noReviewer';
  }
}

/** 自分の PR を分ける順。対応が要るものを先に置く */
const REVIEW_GROUP_ORDER: readonly ReviewGroupId[] = [
  'needsAction',
  'waiting',
  'approved',
  'noReviewer',
];

export interface ReviewGroup {
  id: ReviewGroupId;
  items: WorkItem[];
}

/** 自分の PR を、対応の要否とレビューの進み具合で分ける。項目の無い分類は返さない */
export function reviewGroups(items: WorkItem[]): ReviewGroup[] {
  return REVIEW_GROUP_ORDER.map((id) => ({
    id,
    items: items.filter((item) => reviewGroupOf(item) === id),
  })).filter((group) => group.items.length > 0);
}

/** 自分の PR の分類の名前 */
export function reviewGroupLabel(t: Translate, id: ReviewGroupId): string {
  switch (id) {
    case 'needsAction':
      return t('Needs Your Action');
    case 'waiting':
      return t('Waiting for Review');
    case 'approved':
      return t('Approved');
    case 'noReviewer':
      return t('No Reviewers');
  }
}

/** 一覧の件数。表示しきれない時は「表示数 / 総数」 */
export function categoryDescription(category: CategoryResult): string {
  const shown = category.items.length;
  return category.totalCount > shown ? shown + ' / ' + category.totalCount : String(shown);
}

/** 更新からの経過時間 */
export function formatRelativeTime(t: Translate, iso: string, now: Date): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    return '';
  }
  const minutes = Math.floor((now.getTime() - time) / 60_000);
  if (minutes < 1) {
    return t('just now');
  }
  if (minutes < 60) {
    return t('{0}m ago', minutes);
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t('{0}h ago', hours);
  }
  return t('{0}d ago', Math.floor(hours / 24));
}

export function reviewText(t: Translate, decision: ReviewDecision): string {
  switch (decision) {
    case 'APPROVED':
      return t('Approved');
    case 'CHANGES_REQUESTED':
      return t('Changes requested');
    case 'REVIEW_REQUIRED':
      return t('Review required');
  }
}

function reviewStateText(t: Translate, state: ReviewState): string {
  switch (state) {
    case 'changesRequested':
      return t('Changes requested');
    case 'commented':
      return t('Review comments');
    case 'waiting':
      return t('Waiting for review');
    case 'approved':
      return t('Approved');
    case 'noReviewer':
      return t('No reviewers');
  }
}

function isFailing(state: CheckState | undefined): boolean {
  return state === 'FAILURE' || state === 'ERROR';
}

function isRunning(state: CheckState | undefined): boolean {
  return state === 'PENDING' || state === 'EXPECTED';
}

function checksText(t: Translate, state: CheckState): string {
  if (isFailing(state)) {
    return t('Failed');
  }
  return isRunning(state) ? t('Running') : t('Passed');
}

function reference(item: WorkItem): string {
  return item.repository + '#' + item.number;
}

/** サイドバーの一覧。PR とレビュー依頼の一覧、Issue の一覧の 2 つ */
export type ViewKind = 'pullRequests' | 'issues';

/** 一覧に出す種類だけを、並び順を保って取り出す */
export function categoriesForView(view: ViewKind, categories: CategoryResult[]): CategoryResult[] {
  return categories.filter((category) => isIssueCategory(category.id) === (view === 'issues'));
}

/** 一覧の行の右側に出す説明。状態は対応が要るものだけを出す */
export function itemDescription(
  t: Translate,
  item: WorkItem,
  now: Date,
  options: { hideRepository?: boolean; showPendingReviewers?: boolean } = {}
): string {
  const parts = [options.hideRepository ? '#' + item.number : reference(item)];
  if (item.kind === 'pullRequest') {
    if (item.isDraft) {
      parts.push(t('Draft'));
    }
    if (
      item.reviewState === 'approved' ||
      item.reviewState === 'changesRequested' ||
      item.reviewState === 'commented'
    ) {
      parts.push(reviewStateText(t, item.reviewState));
    }
    if (
      options.showPendingReviewers &&
      item.reviewState === 'waiting' &&
      item.pendingReviewers &&
      item.pendingReviewers.length > 0
    ) {
      parts.push(item.pendingReviewers.join(', '));
    }
    if (isFailing(item.checkState)) {
      parts.push(t('CI failed'));
    } else if (isRunning(item.checkState)) {
      parts.push(t('CI running'));
    }
    if (item.mergeable === 'CONFLICTING') {
      parts.push(t('Conflicts'));
    }
  }
  const updated = formatRelativeTime(t, item.updatedAt, now);
  if (updated !== '') {
    parts.push(updated);
  }
  return parts.join(' · ');
}

/** 行のアイコン。id は codicon、color は ThemeColor の id */
export interface ItemIcon {
  id: string;
  color?: string;
}

/** 状態が一目で分かるように、対応の急ぐものほど目立つ色にする */
export function itemIcon(item: WorkItem): ItemIcon {
  if (item.kind === 'issue') {
    return { id: 'issues', color: 'charts.green' };
  }
  if (item.isDraft) {
    return { id: 'git-pull-request-draft' };
  }
  const id = 'git-pull-request';
  if (isFailing(item.checkState) || item.mergeable === 'CONFLICTING') {
    return { id, color: 'charts.red' };
  }
  if (item.reviewState === 'changesRequested' || item.reviewState === 'commented') {
    return { id, color: 'charts.orange' };
  }
  if (isRunning(item.checkState)) {
    return { id, color: 'charts.yellow' };
  }
  if (item.reviewState === 'approved') {
    return { id, color: 'charts.green' };
  }
  return { id };
}

/** Markdown の記号を、文字として表示されるようにする */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|<>~]/g, (c) => '\\' + c);
}

/** 行にマウスを載せた時の詳細（Markdown） */
export function itemTooltip(t: Translate, item: WorkItem, now: Date): string {
  const lines = ['**' + escapeMarkdown(item.title) + '**'];
  // リポジトリ名とユーザー名は英数字、-、_、. だけなので、Markdown として解釈されない
  lines.push(item.author ? t('{0} by @{1}', reference(item), item.author) : reference(item));
  const updated = formatRelativeTime(t, item.updatedAt, now);
  if (updated !== '') {
    lines.push(t('Updated: {0}', updated));
  }
  if (item.kind === 'pullRequest') {
    if (item.isDraft) {
      lines.push(t('Draft'));
    }
    if (item.reviewState) {
      lines.push(t('Review: {0}', reviewStateText(t, item.reviewState)));
    }
    if (item.pendingReviewers && item.pendingReviewers.length > 0) {
      lines.push(t('Reviewers: {0}', item.pendingReviewers.join(', ')));
    }
    if (item.checkState) {
      lines.push(t('Checks: {0}', checksText(t, item.checkState)));
    }
    if (item.mergeable === 'CONFLICTING') {
      lines.push(t('Conflicts with the base branch'));
    }
  }
  if (item.labels.length > 0) {
    lines.push(
      t('Labels: {0}', item.labels.map((label) => '`' + label.replace(/`/g, '') + '`').join(' '))
    );
  }
  lines.push(t('Comments: {0}', item.commentCount));
  return lines.join('  \n');
}

/** PR をチェックアウトするコマンド。端末に送るので、PR の URL の形だけを受け付ける */
export function buildCheckoutCommand(url: string): string | undefined {
  return /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+$/.test(url)
    ? 'gh pr checkout ' + url
    : undefined;
}

/** 一覧の変化を知らせる文面 */
export function notificationMessage(t: Translate, event: ChangeEvent): string {
  const target = reference(event.item) + ' ' + event.item.title;
  switch (event.type) {
    case 'reviewRequested':
      return t('Review requested: {0}', target);
    case 'assigned':
      return t('Assigned to you: {0}', target);
    case 'checksFailed':
      return t('CI failed: {0}', target);
    case 'approved':
      return t('Approved: {0}', target);
    case 'changesRequested':
      return t('Changes requested: {0}', target);
    case 'commented':
      return t('Review comments: {0}', target);
    case 'mentioned':
      return t('Mentioned you: {0}', target);
  }
}

/** ステータスバーとバッジに出す件数 */
export interface Summary {
  /** 自分へのレビュー依頼の総数 */
  reviewRequests: number;
  /** 自分の PR のうち、「対応が必要」に入るもの（ドラフトは除く） */
  needsAttention: number;
}

export function summarize(categories: CategoryResult[]): Summary {
  const find = (id: CategoryId): CategoryResult | undefined => categories.find((c) => c.id === id);
  const needsAttention = (find('createdPullRequests')?.items ?? []).filter(
    (item) => !item.isDraft && reviewGroupOf(item) === 'needsAction'
  ).length;
  return { reviewRequests: find('reviewRequests')?.totalCount ?? 0, needsAttention };
}
