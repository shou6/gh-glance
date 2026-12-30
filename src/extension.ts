import { randomUUID } from 'crypto';
import * as vscode from 'vscode';
import { registerCommands } from './dashboard/commands';
import { DashboardController } from './dashboard/controller';
import { NotificationGate } from './notify/gate';
import { DashboardNode, DashboardProvider } from './view/dashboardProvider';
import { DetailPanels } from './view/detailPanel';

/** エントリポイント。登録だけを行い、ロジックは各モジュールに置く */
export function activate(context: vscode.ExtensionContext): void {
  // PR（レビュー依頼を含む）と Issue を、サイドバーの別々の一覧に出す
  const views = (['pullRequests', 'issues'] as const).map((kind) => {
    const provider = new DashboardProvider(kind);
    const treeView = vscode.window.createTreeView<DashboardNode>('ghGlance.' + kind, {
      treeDataProvider: provider,
      showCollapseAll: true,
    });
    return { provider, treeView };
  });
  // 記録はウィンドウの間で分け合うので、ワークスペースごとではないフォルダーに置く
  const gate = new NotificationGate(
    vscode.Uri.joinPath(context.globalStorageUri, 'notifications').fsPath,
    randomUUID()
  );
  const controller = new DashboardController(views, context.workspaceState, gate);
  const panels = new DetailPanels(controller);
  context.subscriptions.push(
    panels,
    vscode.commands.registerCommand('ghGlance.openDetails', (arg: unknown) => {
      const node = arg as Partial<DashboardNode> | undefined;
      if (node?.kind === 'item' && 'item' in node) {
        panels.open(node as Extract<DashboardNode, { kind: 'item' }>);
      }
    }),
    ...views.flatMap((view) => [view.provider, view.treeView]),
    controller,
    ...registerCommands(controller),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('ghGlance')) {
        controller.reloadConfig();
      }
    }),
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) {
        void controller.windowFocused();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => controller.workspaceChanged())
  );
  controller.start();
}

export function deactivate(): void {}
