import type {
  CategoryResult,
  CheckState,
  Mergeable,
  ReviewDecision,
  ReviewState,
  SearchResult,
  WorkItem,
} from './model';
import { CATEGORIES } from './queries';

export type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

export function login(value: unknown): string | undefined {
  return isObject(value) && typeof value.login === 'string' ? value.login : undefined;
}

export function nodes(value: unknown): unknown[] {
  return isObject(value) && Array.isArray(value.nodes) ? value.nodes : [];
}

function checkState(commits: unknown): CheckState | undefined {
  const last = nodes(commits).at(-1);
  const commit = isObject(last) ? last.commit : undefined;
  const rollup = isObject(commit) ? commit.statusCheckRollup : undefined;
  return oneOf(isObject(rollup) ? rollup.state : undefined, [
    'SUCCESS',
    'FAILURE',
    'ERROR',
    'PENDING',
    'EXPECTED',
  ] as const);
}

/** レビューの依頼先。読めない依頼先（Mannequin など）は飛ばす */
function pendingReviewers(reviewRequests: unknown): string[] {
  return nodes(reviewRequests)
    .map((request) => {
      const reviewer = isObject(request) ? request.requestedReviewer : undefined;
      if (!isObject(reviewer)) {
        return '';
      }
      if (reviewer.__typename === 'Team') {
        const org = login(reviewer.organization);
        const slug = str(reviewer.slug);
        return org && slug ? '@' + org + '/' + slug : '';
      }
      return str(reviewer.login);
    })
    .filter((name) => name !== '');
}

/** レビュアーごとの最新のレビュー（承認か変更の要求） */
function latestReviews(value: unknown): { author: string; state: string }[] {
  return nodes(value).flatMap((review) => {
    const author = isObject(review) ? login(review.author) : undefined;
    return isObject(review) && author ? [{ author, state: str(review.state) }] : [];
  });
}

/**
 * PR のレビューの進み具合。
 * もう一度依頼しているレビュアーの変更の要求やコメントは、対応済みとみなして待ちにする。
 * コメントだけのレビューは、GitHub が依頼を外すので、待ちにも承認にも入らない。
 * 作者が自分のスレッドに返信した時のレビューは数えない
 */
function reviewStateOf(
  decision: ReviewDecision | undefined,
  author: string | undefined,
  pending: string[],
  opinionated: { author: string; state: string }[],
  latest: { author: string; state: string }[]
): ReviewState {
  const isOpen = (review: { author: string }) =>
    review.author !== author && !pending.includes(review.author);
  const decided = opinionated.filter(isOpen);
  if (
    decision === 'CHANGES_REQUESTED' ||
    decided.some((review) => review.state === 'CHANGES_REQUESTED')
  ) {
    return 'changesRequested';
  }
  // 承認したあとのコメントは、承認を取り消すものではない
  const approvers = new Set(
    decided.filter((review) => review.state === 'APPROVED').map((review) => review.author)
  );
  if (
    latest.some(
      (review) => isOpen(review) && review.state === 'COMMENTED' && !approvers.has(review.author)
    )
  ) {
    return 'commented';
  }
  if (pending.length > 0) {
    return 'waiting';
  }
  if (decision === 'APPROVED' || approvers.size > 0) {
    return 'approved';
  }
  return 'noReviewer';
}

function parseItem(node: unknown): WorkItem | undefined {
  if (!isObject(node) || (node.__typename !== 'Issue' && node.__typename !== 'PullRequest')) {
    return undefined;
  }
  const item: WorkItem = {
    kind: node.__typename === 'PullRequest' ? 'pullRequest' : 'issue',
    number: num(node.number),
    title: str(node.title),
    url: str(node.url),
    updatedAt: str(node.updatedAt),
    author: login(node.author),
    repository: isObject(node.repository) ? str(node.repository.nameWithOwner) : '',
    labels: nodes(node.labels)
      .map((label) => (isObject(label) ? str(label.name) : ''))
      .filter((name) => name !== ''),
    commentCount: isObject(node.comments) ? num(node.comments.totalCount) : 0,
    isDraft: node.isDraft === true,
  };
  if (item.kind === 'pullRequest') {
    const reviewDecision: ReviewDecision | undefined = oneOf(node.reviewDecision, [
      'APPROVED',
      'CHANGES_REQUESTED',
      'REVIEW_REQUIRED',
    ] as const);
    const mergeable: Mergeable | undefined = oneOf(node.mergeable, [
      'MERGEABLE',
      'CONFLICTING',
      'UNKNOWN',
    ] as const);
    const checks = checkState(node.commits);
    if (reviewDecision) {
      item.reviewDecision = reviewDecision;
    }
    if (checks) {
      item.checkState = checks;
    }
    if (mergeable) {
      item.mergeable = mergeable;
    }
    item.pendingReviewers = pendingReviewers(node.reviewRequests);
    item.reviewState = reviewStateOf(
      reviewDecision,
      item.author,
      item.pendingReviewers,
      latestReviews(node.latestOpinionatedReviews),
      latestReviews(node.latestReviews)
    );
  }
  return item.url === '' ? undefined : item;
}

/** GraphQL の search 1 つ分を読む。読めない要素（権限が無いなどで null）は飛ばす */
export function parseSearchResults(connection: unknown): SearchResult {
  const items = nodes(connection)
    .map(parseItem)
    .filter((item): item is WorkItem => item !== undefined);
  return { items, totalCount: isObject(connection) ? num(connection.issueCount) : items.length };
}

/** gh api graphql の出力。data が一部だけで errors を伴うことがある */
export interface GraphQLBody {
  data: Json;
  /** 一部の結果を読めなかった理由（SAML SSO の組織など） */
  warnings: string[];
}

/** gh api graphql の出力を JSON として読む。データが無いエラーは例外にする */
export function parseGraphQLBody(body: string): GraphQLBody {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error('GitHub returned a response that is not JSON.');
  }
  if (!isObject(json)) {
    throw new Error('GitHub returned a response that is not JSON.');
  }
  const errors = Array.isArray(json.errors)
    ? json.errors.map((e) => (isObject(e) ? str(e.message) : String(e))).filter((m) => m !== '')
    : [];
  if (!isObject(json.data)) {
    throw new Error(errors.length > 0 ? errors.join('; ') : 'GitHub returned no data.');
  }
  return { data: json.data, warnings: [...new Set(errors)] };
}

/** buildDashboardRequest の応答を、CATEGORIES の一覧に振り分ける */
export function parseDashboardResponse(body: string): {
  categories: CategoryResult[];
  warnings: string[];
} {
  const { data, warnings } = parseGraphQLBody(body);
  const categories = CATEGORIES.map((category, i) => ({
    id: category.id,
    ...parseSearchResults(data['c' + i]),
  }));
  return { categories, warnings };
}
