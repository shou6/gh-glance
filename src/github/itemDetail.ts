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
}

/** 未解決のレビューのスレッド */
export interface DetailThread {
  path: string;
  line: number | undefined;
  isOutdated: boolean;
  comments: DetailComment[];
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
  checks: DetailCheck[];
}

export function buildItemDetailRequest(_url: string): GraphQLRequest {
  throw new Error('not implemented');
}

export function parseItemDetail(_body: string): ItemDetail {
  throw new Error('not implemented');
}
