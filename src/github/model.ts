/** 一覧の種類。並び順は画面に出す順 */
export type CategoryId =
  | 'reviewRequests'
  | 'createdPullRequests'
  | 'assignedPullRequests'
  | 'reviewedPullRequests'
  | 'mentionedPullRequests'
  | 'createdIssues'
  | 'assignedIssues'
  | 'mentionedIssues';

/** PR のレビューの判定（GitHub の reviewDecision） */
export type ReviewDecision = 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED';

/**
 * PR のレビューの進み具合。reviewDecision は必須レビューのあるリポジトリでしか値が入らないので、
 * 依頼先とレビュアーごとの最新のレビューから決める
 */
export type ReviewState = 'changesRequested' | 'commented' | 'waiting' | 'approved' | 'noReviewer';

/** PR の最新のコミットの CI の結果（GitHub の statusCheckRollup.state） */
export type CheckState = 'SUCCESS' | 'FAILURE' | 'ERROR' | 'PENDING' | 'EXPECTED';

/** PR をベースのブランチへマージできるか */
export type Mergeable = 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';

/** 一覧に出す Issue または PR */
export interface WorkItem {
  kind: 'issue' | 'pullRequest';
  number: number;
  title: string;
  url: string;
  /** ISO 8601 */
  updatedAt: string;
  /** 退会したユーザー（ghost）の時は undefined */
  author: string | undefined;
  /** owner/name */
  repository: string;
  labels: string[];
  commentCount: number;
  isDraft: boolean;
  reviewDecision?: ReviewDecision;
  checkState?: CheckState;
  mergeable?: Mergeable;
  /** まだレビューしていない依頼先。ユーザーとボットは login、チームは @組織/チーム */
  pendingReviewers?: string[];
  reviewState?: ReviewState;
}

/** 検索 1 回分の結果 */
export interface SearchResult {
  items: WorkItem[];
  /** 検索に一致した総数。items は先頭の maxItems 件だけ */
  totalCount: number;
}

/** 一覧 1 つ分の結果 */
export interface CategoryResult extends SearchResult {
  id: CategoryId;
}

/** 一覧を作る時の条件 */
export interface DashboardOptions {
  /** すべての検索に足す条件（例：org:acme） */
  extraQualifiers: string;
  /** チームへのレビュー依頼も含めるか */
  includeTeamReviewRequests: boolean;
  /** 一覧ごとに取得する件数（1〜100） */
  maxItems: number;
}
