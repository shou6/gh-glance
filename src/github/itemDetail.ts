import { isObject, login, nodes, num, parseGraphQLBody, str } from './parse';
import type { GraphQLRequest } from './queries';
import type { Mergeable, ReviewDecision } from './model';

/** コメント 1 件。本文は GitHub が安全な形に整えた HTML */
export interface DetailComment {
  author: string | undefined;
  /** ISO 8601 */
  createdAt: string;
  bodyHtml: string;
}

/** 本文のあるレビュー */
export interface DetailReview extends DetailComment {
  /** GitHub の PullRequestReviewState（APPROVED など） */
  state: string;
  /** レビューで付けた行へのコメント */
  comments: ReviewLineComment[];
}

/** レビューで付けた行へのコメント */
export interface ReviewLineComment {
  path: string;
  line: number | undefined;
  bodyHtml: string;
  /** コメントした行までの差分（ハンク 1 つ） */
  diffHunk?: string;
}

/** 未解決のレビューのスレッド */
export interface DetailThread {
  /** 返信と解決に使う ID */
  id: string;
  path: string;
  line: number | undefined;
  isOutdated: boolean;
  comments: DetailComment[];
  /** 最初のコメントを付けた行までの差分 */
  diffHunk?: string;
}

/** CI のチェック 1 つ */
export interface DetailCheck {
  name: string;
  state: 'success' | 'failure' | 'pending' | 'neutral';
  url: string | undefined;
}

/** 詳細パネルに出す Issue または PR */
export interface ItemDetail {
  kind: 'issue' | 'pullRequest';
  /** PR の node ID。行へのコメント付きのレビューを送る時に使う */
  pullRequestId?: string;
  number: number;
  title: string;
  url: string;
  /** owner/name */
  repository: string;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  author: string | undefined;
  createdAt: string;
  bodyHtml: string;
  labels: string[];
  /** 担当者のユーザー名 */
  assignees: string[];
  /** レビューを依頼している人（ユーザー名）とチーム（org/team）。PR だけ */
  reviewRequests: string[];
  /** 自分が作ったものか。自分の PR はレビューできない */
  viewerDidAuthor: boolean;
  isDraft: boolean;
  headRefName?: string;
  baseRefName?: string;
  reviewDecision?: ReviewDecision;
  mergeable?: Mergeable;
  comments: DetailComment[];
  reviews: DetailReview[];
  unresolvedThreads: DetailThread[];
  /** 解決済みのスレッド */
  resolvedThreads: DetailThread[];
  checks: DetailCheck[];
}

const COMMENT_FIELDS = 'author { login } createdAt bodyHTML';

const QUERY = `query($url: URI!) {
  resource(url: $url) {
    __typename
    ... on Issue {
      number title url state createdAt bodyHTML viewerDidAuthor
      author { login }
      repository { nameWithOwner }
      labels(first: 20) { nodes { name } }
      assignees(first: 20) { nodes { login } }
      comments(last: 50) { nodes { ${COMMENT_FIELDS} } }
    }
    ... on PullRequest {
      id number title url state createdAt bodyHTML viewerDidAuthor
      isDraft headRefName baseRefName reviewDecision mergeable
      author { login }
      repository { nameWithOwner }
      labels(first: 20) { nodes { name } }
      assignees(first: 20) { nodes { login } }
      comments(last: 50) { nodes { ${COMMENT_FIELDS} } }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { __typename ... on User { login } ... on Team { combinedSlug } } }
      }
      reviews(last: 30) {
        nodes { state ${COMMENT_FIELDS} comments(first: 30) { nodes { path line originalLine bodyHTML diffHunk } } }
      }
      reviewThreads(first: 50) {
        nodes {
          id isResolved isOutdated path line
          comments(first: 20) { nodes { ${COMMENT_FIELDS} diffHunk } }
        }
      }
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 100) {
                nodes {
                  __typename
                  ... on CheckRun { name status conclusion detailsUrl }
                  ... on StatusContext { context state targetUrl }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

/** Issue または PR 1 件の詳細を取る問い合わせ。URL は変数で渡す */
export function buildItemDetailRequest(url: string): GraphQLRequest {
  return { query: QUERY, variables: { url } };
}

const FAILED_CONCLUSIONS = [
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
];

function optionalStr(value: unknown): string | undefined {
  const text = str(value);
  return text === '' ? undefined : text;
}

function comment(value: unknown): DetailComment | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  return {
    author: login(value.author),
    createdAt: str(value.createdAt),
    bodyHtml: str(value.bodyHTML),
  };
}

function comments(value: unknown): DetailComment[] {
  return nodes(value).flatMap((node) => {
    const parsed = comment(node);
    return parsed ? [parsed] : [];
  });
}

/** レビューで付けた行へのコメント。古くなった行は元の行番号を使う */
function lineComments(value: unknown): ReviewLineComment[] {
  return nodes(value).flatMap((node) => {
    if (!isObject(node)) {
      return [];
    }
    const line = num(node.line) || num(node.originalLine);
    const parsed: ReviewLineComment = {
      path: str(node.path),
      line: line > 0 ? line : undefined,
      bodyHtml: str(node.bodyHTML),
    };
    const hunk = str(node.diffHunk);
    if (hunk !== '') {
      parsed.diffHunk = hunk;
    }
    return [parsed];
  });
}

/** 本文か行へのコメントがあるレビュー。どちらも無い承認などは出さない */
function reviews(value: unknown): DetailReview[] {
  return nodes(value).flatMap((node) => {
    const parsed = comment(node);
    if (!parsed || !isObject(node)) {
      return [];
    }
    const lines = lineComments(node.comments);
    return parsed.bodyHtml.trim() !== '' || lines.length > 0
      ? [
          {
            author: parsed.author,
            state: str(node.state),
            createdAt: parsed.createdAt,
            bodyHtml: parsed.bodyHtml,
            comments: lines,
          },
        ]
      : [];
  });
}

/** resolved が true なら解決済みの、false なら未解決のスレッド */
function threads(value: unknown, resolved: boolean): DetailThread[] {
  return nodes(value).flatMap((thread) => {
    if (!isObject(thread) || thread.isResolved !== resolved) {
      return [];
    }
    const line = num(thread.line);
    const parsed: DetailThread = {
      id: str(thread.id),
      path: str(thread.path),
      line: line > 0 ? line : undefined,
      isOutdated: thread.isOutdated === true,
      comments: comments(thread.comments),
    };
    const first = nodes(thread.comments)[0];
    const hunk = isObject(first) ? str(first.diffHunk) : '';
    if (hunk !== '') {
      parsed.diffHunk = hunk;
    }
    return [parsed];
  });
}

function checkRunState(status: string, conclusion: string): DetailCheck['state'] {
  if (status !== 'COMPLETED') {
    return 'pending';
  }
  if (conclusion === 'SUCCESS') {
    return 'success';
  }
  return FAILED_CONCLUSIONS.includes(conclusion) ? 'failure' : 'neutral';
}

function statusState(state: string): DetailCheck['state'] {
  switch (state) {
    case 'SUCCESS':
      return 'success';
    case 'FAILURE':
    case 'ERROR':
      return 'failure';
    case 'PENDING':
    case 'EXPECTED':
      return 'pending';
    default:
      return 'neutral';
  }
}

function checks(commits: unknown): DetailCheck[] {
  const last = nodes(commits).at(-1);
  const commit = isObject(last) ? last.commit : undefined;
  const rollup = isObject(commit) ? commit.statusCheckRollup : undefined;
  return nodes(isObject(rollup) ? rollup.contexts : undefined).flatMap((node): DetailCheck[] => {
    if (!isObject(node)) {
      return [];
    }
    if (node.__typename === 'CheckRun') {
      return [
        {
          name: str(node.name),
          state: checkRunState(str(node.status), str(node.conclusion)),
          url: optionalStr(node.detailsUrl),
        },
      ];
    }
    if (node.__typename === 'StatusContext') {
      return [
        {
          name: str(node.context),
          state: statusState(str(node.state)),
          url: optionalStr(node.targetUrl),
        },
      ];
    }
    return [];
  });
}

function logins(value: unknown): string[] {
  return nodes(value)
    .map((node) => login(node) ?? '')
    .filter((name) => name !== '');
}

function reviewRequests(value: unknown): string[] {
  return nodes(value).flatMap((node) => {
    const reviewer = isObject(node) ? node.requestedReviewer : undefined;
    if (!isObject(reviewer)) {
      return [];
    }
    const name = reviewer.__typename === 'Team' ? str(reviewer.combinedSlug) : str(reviewer.login);
    return name === '' ? [] : [name];
  });
}

const STATES = ['OPEN', 'CLOSED', 'MERGED'] as const;
const REVIEW_DECISIONS = ['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED'] as const;
const MERGEABLES = ['MERGEABLE', 'CONFLICTING', 'UNKNOWN'] as const;

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

/** buildItemDetailRequest の応答を読む。見つからない時は例外にする */
export function parseItemDetail(body: string): ItemDetail {
  const resource = parseGraphQLBody(body).data.resource;
  if (
    !isObject(resource) ||
    (resource.__typename !== 'Issue' && resource.__typename !== 'PullRequest')
  ) {
    throw new Error('The issue or pull request was not found.');
  }
  const repository = isObject(resource.repository) ? str(resource.repository.nameWithOwner) : '';
  const detail: ItemDetail = {
    kind: resource.__typename === 'Issue' ? 'issue' : 'pullRequest',
    number: num(resource.number),
    title: str(resource.title),
    url: str(resource.url),
    repository,
    state: oneOf(resource.state, STATES) ?? 'OPEN',
    author: login(resource.author),
    createdAt: str(resource.createdAt),
    bodyHtml: str(resource.bodyHTML),
    labels: nodes(resource.labels)
      .map((label) => (isObject(label) ? str(label.name) : ''))
      .filter((name) => name !== ''),
    assignees: logins(resource.assignees),
    reviewRequests: [],
    viewerDidAuthor: resource.viewerDidAuthor === true,
    isDraft: resource.isDraft === true,
    comments: comments(resource.comments),
    reviews: [],
    unresolvedThreads: [],
    resolvedThreads: [],
    checks: [],
  };
  if (resource.__typename === 'PullRequest') {
    const head = optionalStr(resource.headRefName);
    const base = optionalStr(resource.baseRefName);
    const decision = oneOf(resource.reviewDecision, REVIEW_DECISIONS);
    const mergeable = oneOf(resource.mergeable, MERGEABLES);
    const id = optionalStr(resource.id);
    if (id) {
      detail.pullRequestId = id;
    }
    if (head) {
      detail.headRefName = head;
    }
    if (base) {
      detail.baseRefName = base;
    }
    if (decision) {
      detail.reviewDecision = decision;
    }
    if (mergeable) {
      detail.mergeable = mergeable;
    }
    detail.reviewRequests = reviewRequests(resource.reviewRequests);
    detail.reviews = reviews(resource.reviews);
    detail.unresolvedThreads = threads(resource.reviewThreads, false);
    detail.resolvedThreads = threads(resource.reviewThreads, true);
    detail.checks = checks(resource.commits);
  }
  return detail;
}

/** 詳細パネルで選び直す時の候補 */
export interface RepoOptions {
  labels: string[];
  /** 担当者とレビュアーに選べる人 */
  users: string[];
}

const REPO_OPTIONS_QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { name } }
    assignableUsers(first: 100) { nodes { login } }
  }
}`;

/** リポジトリのラベルと、担当者やレビュアーに選べる人を取る問い合わせ。repository は owner/name */
export function buildRepoOptionsRequest(repository: string): GraphQLRequest {
  const [owner, name] = repository.split('/');
  return { query: REPO_OPTIONS_QUERY, variables: { owner: owner ?? '', name: name ?? '' } };
}

/** buildRepoOptionsRequest の応答を読む */
export function parseRepoOptions(body: string): RepoOptions {
  const repository = parseGraphQLBody(body).data.repository;
  if (!isObject(repository)) {
    throw new Error('The repository was not found.');
  }
  return {
    labels: nodes(repository.labels)
      .map((label) => (isObject(label) ? str(label.name) : ''))
      .filter((name) => name !== ''),
    users: logins(repository.assignableUsers),
  };
}
