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
import { parseDashboardResponse, parseGraphQLBody, parseSearchResults } from './parse';
import { GraphQLRequest, buildDashboardRequest, buildSearchRequest } from './queries';

/** 外部コマンドを動かす関数。本番は child_process、テストはフェイクを渡す */
export type CommandRunner = (
  file: string,
  args: string[]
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

  /** 5 つの一覧を取る */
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
    const stdout = await this.graphql(host, request);
    const errors = graphQLErrors(stdout);
    if (errors.length > 0) {
      throw new GhError(classifyGhFailure(errors.join('\n')), errors.join('\n'));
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
  private async exec(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
    try {
      return await this.run(this.ghPath, args);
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
