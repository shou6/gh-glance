import { isObject, login, nodes, num, parseGraphQLBody, str } from './parse';
import type { GraphQLRequest } from './queries';

/** 未解決のレビューコメント（スレッドの最初のコメント） */
export interface ReviewComment {
  author: string | undefined;
  path: string;
  line: number | undefined;
  body: string;
}

/** 本文のあるレビュー */
export interface ReviewSummary {
  author: string | undefined;
  /** GitHub の PullRequestReviewState（CHANGES_REQUESTED など） */
  state: string;
  body: string;
}

/** AI に渡すための、一覧には無い詳しい情報 */
export interface ItemContext {
  body: string;
  labels: string[];
  /** PR だけ */
  headRefName?: string;
  /** PR だけ */
  baseRefName?: string;
  unresolvedComments: ReviewComment[];
  reviews: ReviewSummary[];
  /** 最新のコミットで失敗したチェックの名前 */
  failedChecks: string[];
}

const QUERY = `query($url: URI!) {
  resource(url: $url) {
    __typename
    ... on Issue {
      body
      labels(first: 20) { nodes { name } }
    }
    ... on PullRequest {
      body
      headRefName
      baseRefName
      labels(first: 20) { nodes { name } }
      reviewThreads(first: 50) {
        nodes {
          isResolved
          isOutdated
          path
          line
          comments(first: 1) { nodes { author { login } body } }
        }
      }
      reviews(last: 20) { nodes { author { login } state body } }
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 100) {
                nodes {
                  __typename
                  ... on CheckRun { name conclusion }
                  ... on StatusContext { context state }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

/** Issue または PR 1 件の詳しい情報を取る問い合わせ。URL は変数で渡す */
export function buildItemContextRequest(url: string): GraphQLRequest {
  return { query: QUERY, variables: { url } };
}

const FAILED_CONCLUSIONS = [
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
];
const FAILED_STATES = ['FAILURE', 'ERROR'];

function failedChecks(commits: unknown): string[] {
  const last = nodes(commits).at(-1);
  const commit = isObject(last) ? last.commit : undefined;
  const rollup = isObject(commit) ? commit.statusCheckRollup : undefined;
  const names = nodes(isObject(rollup) ? rollup.contexts : undefined).flatMap((node) => {
    if (!isObject(node)) {
      return [];
    }
    if (node.__typename === 'CheckRun' && FAILED_CONCLUSIONS.includes(str(node.conclusion))) {
      return [str(node.name)];
    }
    if (node.__typename === 'StatusContext' && FAILED_STATES.includes(str(node.state))) {
      return [str(node.context)];
    }
    return [];
  });
  return [...new Set(names.filter((name) => name !== ''))];
}

function unresolvedComments(threads: unknown): ReviewComment[] {
  return nodes(threads).flatMap((thread) => {
    if (!isObject(thread) || thread.isResolved !== false) {
      return [];
    }
    const first = nodes(thread.comments)[0];
    if (!isObject(first) || str(first.body).trim() === '') {
      return [];
    }
    const line = num(thread.line);
    return [
      {
        author: login(first.author),
        path: str(thread.path),
        line: line > 0 ? line : undefined,
        body: str(first.body),
      },
    ];
  });
}

function reviews(value: unknown): ReviewSummary[] {
  return nodes(value).flatMap((review) =>
    isObject(review) && str(review.body).trim() !== ''
      ? [{ author: login(review.author), state: str(review.state), body: str(review.body) }]
      : []
  );
}

/** buildItemContextRequest の応答を読む。見つからない時は例外にする */
export function parseItemContext(body: string): ItemContext {
  const resource = parseGraphQLBody(body).data.resource;
  if (
    !isObject(resource) ||
    (resource.__typename !== 'Issue' && resource.__typename !== 'PullRequest')
  ) {
    throw new Error('The issue or pull request was not found.');
  }
  const context: ItemContext = {
    body: str(resource.body),
    labels: nodes(resource.labels)
      .map((label) => (isObject(label) ? str(label.name) : ''))
      .filter((name) => name !== ''),
    unresolvedComments: [],
    reviews: [],
    failedChecks: [],
  };
  if (resource.__typename === 'PullRequest') {
    if (str(resource.headRefName) !== '') {
      context.headRefName = str(resource.headRefName);
    }
    if (str(resource.baseRefName) !== '') {
      context.baseRefName = str(resource.baseRefName);
    }
    context.unresolvedComments = unresolvedComments(resource.reviewThreads);
    context.reviews = reviews(resource.reviews);
    context.failedChecks = failedChecks(resource.commits);
  }
  return context;
}
