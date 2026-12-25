import { Artifact, parseArtifacts } from './artifacts';
import {
  PendingComment,
  ReviewEvent,
  buildDeleteReviewRequest,
  buildReviewThreadRequest,
  buildStartReviewRequest,
  buildSubmitReviewRequest,
} from './itemActions';
import { ItemContext, buildItemContextRequest, parseItemContext } from './itemContext';
import {
  ItemDetail,
  RepoOptions,
  buildItemDetailRequest,
  buildRepoOptionsRequest,
  parseItemDetail,
  parseRepoOptions,
} from './itemDetail';
import type { CategoryResult, DashboardOptions, SearchResult } from './model';
import {
  isObject,
  parseDashboardResponse,
  parseGraphQLBody,
  parseSearchResults,
  str,
} from './parse';
import { GraphQLRequest, buildDashboardRequest, buildSearchRequest } from './queries';

/** 外部コマンドを動かす関数。input は標準入力に渡す文字列。本番は child_process、テストはフェイクを渡す */
export type CommandRunner = (
  file: string,
  args: string[],
  input?: string
) => Promise<{ stdout: string; stderr: string; code: number }>;

/** gh が失敗した理由。画面に出す案内を分けるために使う */
export type GhFailure = 'notInstalled' | 'notAuthenticated' | 'rateLimited' | 'other';

export class GhError extends Error {
  constructor(
    readonly reason: GhFailure,
    message: string
  ) {
    super(message);
    this.name = 'GhError';
  }
}

/** gh のエラー出力から理由を判定する */
export function classifyGhFailure(stderr: string): GhFailure {
  if (/gh auth login|not logged in|authentication|bad credentials|HTTP 401/i.test(stderr)) {
    return 'notAuthenticated';
  }
  if (/rate limit/i.test(stderr)) {
    return 'rateLimited';
  }
  return 'other';
}

/** gh コマンドの呼び出し。gh の認証をそのまま使うので、トークンを扱わない */
export class GhClient {
  constructor(
    private readonly run: CommandRunner,
    private readonly ghPath: string = 'gh'
  ) {}

  /** 一覧をまとめて取る */
  async fetchDashboard(
    host: string,
    options: DashboardOptions
  ): Promise<{ categories: CategoryResult[]; warnings: string[] }> {
    return parseDashboardResponse(await this.graphql(host, buildDashboardRequest(options)));
  }

  /** PR と Issue をまたいでキーワードで探す */
  async search(
    host: string,
    keyword: string,
    extraQualifiers: string,
    maxItems: number
  ): Promise<SearchResult> {
    const body = await this.graphql(host, buildSearchRequest(keyword, extraQualifiers, maxItems));
    return parseSearchResults(parseGraphQLBody(body).data.c0);
  }

  /** Issue または PR 1 件の本文、未解決のレビューコメント、失敗した CI などを取る */
  async fetchItemContext(host: string, url: string): Promise<ItemContext> {
    return parseItemContext(await this.graphql(host, buildItemContextRequest(url)));
  }

  /** 詳細パネルに出す Issue または PR 1 件 */
  async fetchItemDetail(host: string, url: string): Promise<ItemDetail> {
    return parseItemDetail(await this.graphql(host, buildItemDetailRequest(url)));
  }

  /** 詳細パネルで選び直す時の、ラベルと人の候補 */
  async fetchRepoOptions(host: string, repository: string): Promise<RepoOptions> {
    return parseRepoOptions(await this.graphql(host, buildRepoOptionsRequest(repository)));
  }

  /** GraphQL の変更（mutation）を送る。エラーがあれば GhError にする */
  async mutate(host: string, request: GraphQLRequest): Promise<void> {
    await this.mutateData(host, request);
  }

  /** PR の差分（unified diff）。大きすぎる差分は GitHub が返さず、エラーになる */
  async fetchPullRequestDiff(url: string): Promise<string> {
    const result = await this.exec(['pr', 'diff', url, '--color=never']);
    if (result.code !== 0) {
      const message =
        result.stderr.trim() || result.stdout.trim() || 'gh exited with code ' + result.code;
      throw new GhError(classifyGhFailure(message), message);
    }
    return result.stdout;
  }

  /**
   * PR の最新のコミットに対する Artifact。repository は owner/name。
   * GitHub Enterprise Server など、対応していないサーバーは 404 を返すので undefined にする
   */
  async fetchArtifacts(
    host: string,
    repository: string,
    pullNumber: number
  ): Promise<Artifact[] | undefined> {
    const path = `repos/${repository}/pulls/${pullNumber}/artifacts?per_page=100`;
    const result = await this.exec(['api', '--hostname', host, path]);
    if (result.code !== 0) {
      const message =
        result.stderr.trim() || result.stdout.trim() || 'gh exited with code ' + result.code;
      if (/HTTP 404/.test(message)) {
        return undefined;
      }
      throw new GhError(classifyGhFailure(message), message);
    }
    return Promise.all(
      parseArtifacts(result.stdout).map(async (artifact) => {
        const bodyHtml =
          artifact.kind === 'markdown'
            ? await this.renderMarkdown(host, repository, artifact.source)
            : undefined;
        return bodyHtml === undefined ? artifact : { ...artifact, bodyHtml };
      })
    );
  }

  /** Markdown を GitHub で安全な HTML にする。できなければ undefined */
  private async renderMarkdown(
    host: string,
    repository: string,
    text: string
  ): Promise<string | undefined> {
    const input = JSON.stringify({ text, mode: 'gfm', context: repository });
    const args = ['api', '--hostname', host, 'markdown', '--input', '-'];
    const result = await this.exec(args, input);
    return result.code === 0 ? result.stdout : undefined;
  }

  /**
   * 行へのコメント付きのレビューを送る。
   * 保留中のレビューを作り、コメントを 1 つずつ足してから送る。途中で失敗したら保留中のレビューを消す
   */
  async submitReview(
    host: string,
    pullRequestId: string,
    event: ReviewEvent,
    body: string,
    comments: PendingComment[]
  ): Promise<void> {
    const data = await this.mutateData(host, buildStartReviewRequest(pullRequestId));
    const added = data.addPullRequestReview;
    const review = isObject(added) ? added.pullRequestReview : undefined;
    const reviewId = isObject(review) ? str(review.id) : '';
    if (reviewId === '') {
      throw new GhError('other', 'GitHub did not create the review.');
    }
    try {
      for (const comment of comments) {
        await this.mutateData(host, buildReviewThreadRequest(reviewId, comment));
      }
      await this.mutateData(host, buildSubmitReviewRequest(reviewId, event, body));
    } catch (err) {
      // 書きかけのレビューが GitHub に残ると、次のレビューを作れなくなる
      await this.mutateData(host, buildDeleteReviewRequest(reviewId)).catch(() => undefined);
      throw err;
    }
  }

  /** mutation を送り、応答の data を返す。エラーがあれば GhError にする */
  private async mutateData(
    host: string,
    request: GraphQLRequest
  ): Promise<Record<string, unknown>> {
    const stdout = await this.graphql(host, request);
    const errors = graphQLErrors(stdout);
    if (errors.length > 0) {
      throw new GhError(classifyGhFailure(errors.join('\n')), errors.join('\n'));
    }
    try {
      const json: unknown = JSON.parse(stdout);
      return isObject(json) && isObject(json.data) ? json.data : {};
    } catch {
      return {};
    }
  }

  /** コメントやマージなど、GitHub を変える gh コマンドを動かす */
  async runAction(args: string[]): Promise<void> {
    const result = await this.exec(args);
    if (result.code !== 0) {
      const message =
        result.stderr.trim() || result.stdout.trim() || 'gh exited with code ' + result.code;
      throw new GhError(classifyGhFailure(message), message);
    }
  }

  /** gh を動かす。gh が見つからない時は notInstalled にする */
  private async exec(
    args: string[],
    input?: string
  ): Promise<{ stdout: string; stderr: string; code: number }> {
    try {
      return await this.run(this.ghPath, args, input);
    } catch (err) {
      if (isErrno(err) && err.code === 'ENOENT') {
        throw new GhError('notInstalled', 'GitHub CLI (gh) was not found.');
      }
      throw new GhError('other', err instanceof Error ? err.message : String(err));
    }
  }

  private async graphql(host: string, request: GraphQLRequest): Promise<string> {
    const args = ['api', 'graphql', '--hostname', host, '-f', 'query=' + request.query];
    for (const [name, value] of Object.entries(request.variables)) {
      // -F は数値を数値として送る。-f は常に文字列として送るので、検索語が型変換されない
      args.push(typeof value === 'number' ? '-F' : '-f', name + '=' + String(value));
    }
    const result = await this.exec(args);
    // GraphQL のエラーがあると gh は 0 以外で終わるが、読めた分のデータは出力に含まれる
    if (result.code !== 0 && !hasData(result.stdout)) {
      const message =
        result.stderr.trim() || result.stdout.trim() || 'gh exited with code ' + result.code;
      throw new GhError(classifyGhFailure(message), message);
    }
    return result.stdout;
  }
}

/** GraphQL の応答の errors にあるメッセージ */
function graphQLErrors(stdout: string): string[] {
  try {
    const json: unknown = JSON.parse(stdout);
    if (
      typeof json !== 'object' ||
      json === null ||
      !('errors' in json) ||
      !Array.isArray(json.errors)
    ) {
      return [];
    }
    return json.errors.map((error: unknown) =>
      typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message)
        : String(error)
    );
  } catch {
    return [];
  }
}

function hasData(stdout: string): boolean {
  try {
    const json: unknown = JSON.parse(stdout);
    return typeof json === 'object' && json !== null && 'data' in json && json.data !== null;
  } catch {
    return false;
  }
}

function isErrno(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && 'code' in err;
}
