import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import type { DashboardController } from '../dashboard/controller';
import { readPanelActions } from '../dashboard/config';
import {
  EditField,
  ItemAction,
  PendingComment,
  buildActionArgs,
  buildDraftArgs,
  buildEditArgs,
  buildResolveThreadRequest,
  buildThreadReplyRequest,
  buildTitleArgs,
  reviewEvent,
} from '../github/itemActions';
import type { ItemDetail, RepoOptions } from '../github/itemDetail';
import { DiffFile, findDiffLine, parseUnifiedDiff } from '../github/prDiff';
import type { DashboardNode } from './dashboardProvider';
import {
  ArtifactsView,
  ChangesView,
  HtmlContext,
  PanelActions,
  renderDetailHtml,
  renderMessageHtml,
} from './detailHtml';

type ItemNode = Extract<DashboardNode, { kind: 'item' }>;

/** 一覧の行のコマンドに任せる操作。webview のボタン名とコマンドの対応 */
const ITEM_COMMANDS: Record<string, string> = {
  openInBrowser: 'ghGlance.openInBrowser',
  copyUrl: 'ghGlance.copyUrl',
  checkout: 'ghGlance.checkoutPullRequest',
  askAi: 'ghGlance.askAi',
};

/** 設定でオンにした時だけできる操作と、その設定 */
const GITHUB_ACTIONS: Record<string, keyof PanelActions> = {
  comment: 'comment',
  reviewComment: 'review',
  approve: 'review',
  requestChanges: 'review',
  merge: 'merge',
  close: 'closeReopen',
  reopen: 'closeReopen',
  editLabels: 'labels',
  editAssignees: 'assignees',
  editReviewers: 'reviewers',
  editTitle: 'titleAndDraft',
  markReady: 'titleAndDraft',
  convertToDraft: 'titleAndDraft',
  replyThread: 'reviewThreads',
  replyAndResolve: 'reviewThreads',
  resolveThread: 'reviewThreads',
  addPending: 'review',
  removePending: 'review',
};

/** レビューを送る操作。保留中の行へのコメントがあれば一緒に送る */
const REVIEW_ACTIONS = ['reviewComment', 'approve', 'requestChanges'] as const;
type ReviewAction = (typeof REVIEW_ACTIONS)[number];

function isReviewAction(action: string): action is ReviewAction {
  return (REVIEW_ACTIONS as readonly string[]).includes(action);
}

/** 選び直して変える項目と、ボタンの名前 */
const EDIT_FIELDS: Record<string, EditField> = {
  editLabels: 'labels',
  editAssignees: 'assignees',
  editReviewers: 'reviewers',
};

interface OpenPanel {
  panel: vscode.WebviewPanel;
  node: ItemNode;
  detail?: ItemDetail;
  /** PR の変更されたファイルと、まだ送っていない行へのコメント。パネルを閉じると消える */
  changes: ChangesView;
  /** PR の Artifact。対応していないサーバーでは undefined */
  artifacts?: ArtifactsView;
  nextPendingId: number;
  /** 次の表示で、入力欄の書きかけを消すか */
  resetDrafts: boolean;
}

/** Issue と PR の詳細パネル。1 件につき 1 つのパネルを開き、2 回目は前のパネルを前に出す */
export class DetailPanels implements vscode.Disposable {
  private readonly panels = new Map<string, OpenPanel>();
  private readonly configListener: vscode.Disposable;

  constructor(private readonly controller: DashboardController) {
    this.configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('ghGlance.detailPanel')) {
        for (const open of this.panels.values()) {
          this.render(open);
        }
      }
    });
  }

  dispose(): void {
    this.configListener.dispose();
    for (const open of this.panels.values()) {
      open.panel.dispose();
    }
  }

  open(node: ItemNode): void {
    const existing = this.panels.get(node.item.url);
    if (existing) {
      existing.node = node;
      existing.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'ghGlance.detail',
      '#' + node.item.number + ' ' + node.item.title,
      vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [] }
    );
    panel.iconPath = new vscode.ThemeIcon(
      node.item.kind === 'issue' ? 'issues' : 'git-pull-request'
    );
    const open: OpenPanel = {
      panel,
      node,
      changes: { pending: [] },
      nextPendingId: 1,
      resetDrafts: false,
    };
    this.panels.set(node.item.url, open);
    panel.onDidDispose(() => this.panels.delete(node.item.url));
    panel.webview.onDidReceiveMessage((message: unknown) => void this.handle(open, message));
    void this.load(open);
  }

  private context(open: OpenPanel): HtmlContext {
    const resetDrafts = open.resetDrafts;
    open.resetDrafts = false;
    return {
      nonce: randomBytes(16).toString('base64'),
      cspSource: open.panel.webview.cspSource,
      now: new Date(),
      resetDrafts,
    };
  }

  private async load(open: OpenPanel): Promise<void> {
    if (!open.detail) {
      open.panel.webview.html = renderMessageHtml(
        open.panel.title,
        vscode.l10n.t('Loading...'),
        this.context(open)
      );
    }
    const client = this.controller.client;
    // 差分と Artifact は詳細と一緒に取る。取れなくても、詳細は出す
    const diff =
      open.node.item.kind === 'pullRequest'
        ? client.fetchPullRequestDiff(open.node.item.url).then(
            (text): ChangesView => ({ files: parseUnifiedDiff(text), pending: [] }),
            (err: unknown): ChangesView => ({
              error: err instanceof Error ? err.message : String(err),
              pending: [],
            })
          )
        : undefined;
    const artifacts =
      open.node.item.kind === 'pullRequest'
        ? client
            .fetchArtifacts(open.node.host, open.node.item.repository, open.node.item.number)
            .then(
              (items): ArtifactsView | undefined => (items ? { items } : undefined),
              (err: unknown): ArtifactsView => ({
                error: err instanceof Error ? err.message : String(err),
              })
            )
        : undefined;
    try {
      open.detail = await client.fetchItemDetail(open.node.host, open.node.item.url);
      open.panel.title = '#' + open.detail.number + ' ' + open.detail.title;
      if (diff) {
        const loaded = await diff;
        open.changes = {
          ...loaded,
          pending: keepPending(open.changes.pending, loaded.files),
        };
      }
      open.artifacts = await artifacts;
      this.render(open);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (open.detail) {
        void vscode.window.showWarningMessage(
          vscode.l10n.t('GH Glance: could not load {0}: {1}', open.node.item.url, message)
        );
        return;
      }
      open.panel.webview.html = renderMessageHtml(
        vscode.l10n.t('Could not load {0}', open.node.item.url),
        message,
        this.context(open)
      );
    }
  }

  private render(open: OpenPanel): void {
    if (open.detail) {
      open.panel.webview.html = renderDetailHtml(
        vscode.l10n.t,
        open.detail,
        readPanelActions(),
        this.context(open),
        open.changes,
        open.artifacts
      );
    }
  }

  private async handle(open: OpenPanel, message: unknown): Promise<void> {
    if (typeof message !== 'object' || message === null) {
      return;
    }
    const { action, body, thread, pending, file, side, line } = message as {
      action?: unknown;
      body?: unknown;
      thread?: unknown;
      pending?: unknown;
      file?: unknown;
      side?: unknown;
      line?: unknown;
    };
    if (typeof action !== 'string') {
      return;
    }
    if (action === 'refresh') {
      await this.load(open);
      return;
    }
    const command = ITEM_COMMANDS[action];
    if (command) {
      await vscode.commands.executeCommand(command, open.node);
      return;
    }
    const setting = GITHUB_ACTIONS[action];
    // webview から送られた値なので、設定で許した操作かを改めて確かめる
    if (!setting || !readPanelActions()[setting] || !open.detail) {
      return;
    }
    const detail = open.detail;
    const text = typeof body === 'string' ? body : '';
    const field = EDIT_FIELDS[action];
    if (action === 'addPending') {
      this.addPending(open, detail, { file, side, line, body: text });
    } else if (action === 'removePending') {
      open.changes.pending = open.changes.pending.filter((c) => String(c.id) !== String(pending));
      this.render(open);
    } else if (isReviewAction(action) && open.changes.pending.length > 0) {
      await this.submitReview(open, detail, action, text);
    } else if (field) {
      await this.editField(open, detail, field);
    } else if (action === 'editTitle') {
      await this.editTitle(open, detail);
    } else if (action === 'markReady' || action === 'convertToDraft') {
      const args = buildDraftArgs(detail, action === 'convertToDraft');
      if (args) {
        await this.perform(open, detail, () => this.controller.client.runAction(args));
      }
    } else if (
      action === 'replyThread' ||
      action === 'replyAndResolve' ||
      action === 'resolveThread'
    ) {
      await this.handleThread(open, detail, action, thread, text);
    } else {
      await this.runGitHubAction(open, detail, action as ItemAction, text);
    }
  }

  /** 操作を行い、終わったらパネルと一覧を取り直す。失敗はエラーとして知らせる */
  private async perform(
    open: OpenPanel,
    detail: ItemDetail,
    task: () => Promise<void>
  ): Promise<void> {
    void open.panel.webview.postMessage({ type: 'busy', busy: true });
    try {
      await task();
      open.resetDrafts = true;
      vscode.window.setStatusBarMessage(
        vscode.l10n.t('Done: {0}#{1}', detail.repository, detail.number),
        4000
      );
      await this.load(open);
      void this.controller.refresh(false);
    } catch (err) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t(
          'GH Glance: the operation failed: {0}',
          err instanceof Error ? err.message : String(err)
        )
      );
    } finally {
      void open.panel.webview.postMessage({ type: 'busy', busy: false });
    }
  }

  /** ラベル、担当者、レビュアーを、リポジトリの候補から選び直す */
  private async editField(open: OpenPanel, detail: ItemDetail, field: EditField): Promise<void> {
    const current =
      field === 'labels'
        ? detail.labels
        : field === 'assignees'
          ? detail.assignees
          : // チームへの依頼は候補に出ないので、選び直しの対象にしない
            detail.reviewRequests.filter((name) => !name.includes('/'));
    let options: RepoOptions;
    try {
      options = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Loading...') },
        () => this.controller.client.fetchRepoOptions(open.node.host, detail.repository)
      );
    } catch (err) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t(
          'GH Glance: the operation failed: {0}',
          err instanceof Error ? err.message : String(err)
        )
      );
      return;
    }
    const candidates = field === 'labels' ? options.labels : options.users;
    // PR の作成者は自分の PR のレビュアーになれない
    const names = [...new Set([...current, ...candidates])].filter(
      (name) => field !== 'reviewers' || name !== detail.author
    );
    const placeHolder =
      field === 'labels'
        ? vscode.l10n.t('Select labels')
        : field === 'assignees'
          ? vscode.l10n.t('Select assignees')
          : vscode.l10n.t('Select reviewers');
    const picked = await vscode.window.showQuickPick(
      names.map((name) => ({ label: name, picked: current.includes(name) })),
      { canPickMany: true, placeHolder }
    );
    if (!picked) {
      return;
    }
    const args = buildEditArgs(
      detail,
      field,
      current,
      picked.map((item) => item.label)
    );
    if (args) {
      await this.perform(open, detail, () => this.controller.client.runAction(args));
    }
  }

  private async editTitle(open: OpenPanel, detail: ItemDetail): Promise<void> {
    const title = await vscode.window.showInputBox({
      prompt: vscode.l10n.t('Edit the title of {0}#{1}', detail.repository, detail.number),
      value: detail.title,
    });
    const args = title === undefined ? undefined : buildTitleArgs(detail, detail.title, title);
    if (args) {
      await this.perform(open, detail, () => this.controller.client.runAction(args));
    }
  }

  /** 未解決のレビューのスレッドへの返信と解決 */
  private async handleThread(
    open: OpenPanel,
    detail: ItemDetail,
    action: 'replyThread' | 'replyAndResolve' | 'resolveThread',
    thread: unknown,
    body: string
  ): Promise<void> {
    // webview から送られた ID なので、表示しているスレッドのものかを確かめる
    const target = detail.unresolvedThreads.find((t) => t.id !== '' && t.id === thread);
    if (!target) {
      return;
    }
    if (action !== 'resolveThread' && body.trim() === '') {
      void vscode.window.showWarningMessage(vscode.l10n.t('Write a comment first.'));
      return;
    }
    const host = open.node.host;
    const client = this.controller.client;
    await this.perform(open, detail, async () => {
      if (action !== 'resolveThread') {
        await client.mutate(host, buildThreadReplyRequest(target.id, body));
      }
      if (action !== 'replyThread') {
        await client.mutate(host, buildResolveThreadRequest(target.id));
      }
    });
  }

  /** 差分の行に、保留中のコメントを足す。webview から送られた値なので、差分にある行かを確かめる */
  private addPending(
    open: OpenPanel,
    detail: ItemDetail,
    input: { file: unknown; side: unknown; line: unknown; body: string }
  ): void {
    const target = open.changes.files?.[Number(input.file)];
    const side = input.side === 'LEFT' || input.side === 'RIGHT' ? input.side : undefined;
    const line = Number(input.line);
    if (
      detail.state !== 'OPEN' ||
      !target ||
      !side ||
      !Number.isInteger(line) ||
      !findDiffLine(target, side, line) ||
      input.body.trim() === ''
    ) {
      return;
    }
    open.changes.pending.push({
      id: open.nextPendingId++,
      path: target.path,
      side,
      line,
      body: input.body,
    });
    this.render(open);
  }

  /** 保留中の行へのコメントと一緒に、レビューを送る */
  private async submitReview(
    open: OpenPanel,
    detail: ItemDetail,
    action: ReviewAction,
    body: string
  ): Promise<void> {
    const pullRequestId = detail.pullRequestId;
    if (!pullRequestId || detail.state !== 'OPEN') {
      return;
    }
    // 自分の PR は承認も変更の要求もできない
    if (detail.viewerDidAuthor && action !== 'reviewComment') {
      return;
    }
    const comments = [...open.changes.pending];
    await this.perform(open, detail, async () => {
      await this.controller.client.submitReview(
        open.node.host,
        pullRequestId,
        reviewEvent(action),
        body,
        comments
      );
      const sent = new Set(comments.map((c) => c.id));
      open.changes.pending = open.changes.pending.filter((c) => !sent.has(c.id));
    });
  }

  private async runGitHubAction(
    open: OpenPanel,
    detail: ItemDetail,
    requested: ItemAction,
    body: string
  ): Promise<void> {
    const action = await this.confirm(detail, requested);
    if (!action) {
      return;
    }
    const args = buildActionArgs(action, detail, body);
    if (!args) {
      void vscode.window.showWarningMessage(vscode.l10n.t('Write a comment first.'));
      return;
    }
    await this.perform(open, detail, () => this.controller.client.runAction(args));
  }

  /** 取り消せない、または影響の大きい操作は確かめる。マージは方法を選ぶ */
  private async confirm(detail: ItemDetail, action: ItemAction): Promise<ItemAction | undefined> {
    const reference = detail.repository + '#' + detail.number;
    if (action === 'merge') {
      const picks: (vscode.QuickPickItem & { action: ItemAction })[] = [
        { action: 'merge', label: vscode.l10n.t('Create a Merge Commit') },
        { action: 'squash', label: vscode.l10n.t('Squash and Merge') },
        { action: 'rebase', label: vscode.l10n.t('Rebase and Merge') },
      ];
      const picked = await vscode.window.showQuickPick(picks, {
        placeHolder: vscode.l10n.t('Select how to merge {0}', reference),
      });
      return picked?.action;
    }
    if (action === 'close') {
      const close = vscode.l10n.t('Close');
      const choice = await vscode.window.showWarningMessage(
        vscode.l10n.t('Close {0}?', reference),
        { modal: true },
        close
      );
      return choice === close ? action : undefined;
    }
    return action;
  }
}

/** 差分を取り直した後も、差分に残っている行への保留中のコメントだけを残す */
function keepPending(pending: PendingComment[], files: DiffFile[] | undefined): PendingComment[] {
  if (!files) {
    return pending;
  }
  return pending.filter((comment) => {
    const file = files.find((f) => f.path === comment.path);
    return file !== undefined && findDiffLine(file, comment.side, comment.line) !== undefined;
  });
}
