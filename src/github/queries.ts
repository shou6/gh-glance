import type { CategoryId, DashboardOptions } from './model';

/** gh api graphql に渡す問い合わせ。検索語は変数で渡し、文字列に埋め込まない */
export interface GraphQLRequest {
  query: string;
  variables: Record<string, string | number>;
}

interface CategoryDefinition {
  id: CategoryId;
  /** GitHub の検索の条件 */
  qualifier: string;
}

/**
 * 8 つの一覧。レビュー依頼は自分の対応を待っているので先頭に置く。
 * 自分の PR は自分をアサインすることが多いので、アサインとメンションの一覧からは自分で作ったものを除く
 */
export const CATEGORIES: readonly CategoryDefinition[] = [
  { id: 'reviewRequests', qualifier: 'is:pr is:open review-requested:@me' },
  { id: 'createdPullRequests', qualifier: 'is:pr is:open author:@me' },
  { id: 'assignedPullRequests', qualifier: 'is:pr is:open assignee:@me -author:@me' },
  {
    id: 'reviewedPullRequests',
    // もう一度レビューを頼まれたものはレビュー依頼に出る
    qualifier: 'is:pr is:open reviewed-by:@me -author:@me -review-requested:@me',
  },
  {
    id: 'mentionedPullRequests',
    // レビューを頼まれた PR はレビュー依頼に出る
    qualifier: 'is:pr is:open mentions:@me -author:@me -assignee:@me -review-requested:@me',
  },
  { id: 'createdIssues', qualifier: 'is:issue is:open author:@me' },
  { id: 'assignedIssues', qualifier: 'is:issue is:open assignee:@me -author:@me' },
  { id: 'mentionedIssues', qualifier: 'is:issue is:open mentions:@me -author:@me -assignee:@me' },
];

/** アーカイブ済みを除き、更新の新しい順にした検索語 */
export function searchString(base: string, extraQualifiers: string): string {
  return [base, 'archived:false', extraQualifiers.trim(), 'sort:updated-desc']
    .filter((part) => part !== '')
    .join(' ');
}

const ITEM_FIELDS = `
  __typename
  ... on Issue {
    number title url updatedAt
    author { login }
    repository { nameWithOwner }
    labels(first: 10) { nodes { name } }
    comments { totalCount }
  }
  ... on PullRequest {
    number title url updatedAt isDraft reviewDecision mergeable
    author { login }
    repository { nameWithOwner }
    labels(first: 10) { nodes { name } }
    comments { totalCount }
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    reviewRequests(first: 10) { nodes { requestedReviewer {
      __typename
      ... on User { login }
      ... on Bot { login }
      ... on Team { slug organization { login } }
    } } }
    latestOpinionatedReviews(first: 10) { nodes { state author { login } } }
    latestReviews(first: 10) { nodes { state author { login } } }
  }`;

function buildQuery(count: number): string {
  const indexes = [...Array(count).keys()];
  const params = indexes.map((i) => '$q' + i + ': String!').join(', ');
  const searches = indexes
    .map(
      (i) =>
        `  c${i}: search(query: $q${i}, type: ISSUE, first: $first) { issueCount nodes { ${ITEM_FIELDS} } }`
    )
    .join('\n');
  return `query(${params}, $first: Int!) {\n${searches}\n}`;
}

/** 一覧をまとめて 1 回の GraphQL で取る問い合わせ。c0, c1, ... が CATEGORIES の順に対応する */
export function buildDashboardRequest(options: DashboardOptions): GraphQLRequest {
  const variables: Record<string, string | number> = { first: options.maxItems };
  CATEGORIES.forEach((category, i) => {
    const qualifier =
      category.id === 'reviewRequests' && !options.includeTeamReviewRequests
        ? 'is:pr is:open user-review-requested:@me'
        : category.qualifier;
    variables['q' + i] = searchString(qualifier, options.extraQualifiers);
  });
  return { query: buildQuery(CATEGORIES.length), variables };
}

/** 範囲を絞る検索の条件が入力に含まれているか */
function hasScopeQualifier(keyword: string): boolean {
  return /(^|\s)-?(involves|author|assignee|mentions|commenter|review-requested|repo|org|user):\S/i.test(
    keyword
  );
}

/**
 * PR と Issue をまたいだキーワード検索。
 * 条件が無いと GitHub 全体を探すので、追加の条件も入力の中の条件も無ければ、自分が関わるものに絞る
 */
export function buildSearchRequest(
  keyword: string,
  extraQualifiers: string,
  maxItems: number
): GraphQLRequest {
  const trimmed = keyword.trim();
  const scoped = extraQualifiers.trim() !== '' || hasScopeQualifier(trimmed);
  const base = scoped ? trimmed : trimmed + ' involves:@me';
  return {
    query: buildQuery(1),
    variables: { first: maxItems, q0: searchString(base, extraQualifiers) },
  };
}
