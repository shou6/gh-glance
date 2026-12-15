import * as vscode from 'vscode';
import { registerCommands } from './dashboard/commands';
import { DashboardController } from './dashboard/controller';
import { DashboardNode, DashboardProvider } from './view/dashboardProvider';

/** エントリポイント。登録だけを行い、ロジックは各モジュールに置く */
export function activate(context: vscode.ExtensionContext): void {
  const provider = new DashboardProvider();
  const treeView = vscode.window.createTreeView<DashboardNode>('ghGlance.dashboard', {
    treeDataProvider: provider,
    showCollapseAll: true,
  });
  const controller = new DashboardController(provider, treeView, context.workspaceState);
  context.subscriptions.push(
    provider,
    treeView,
    controller,
    ...registerCommands(controller),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('ghGlance')) {
        controller.reloadConfig();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => controller.workspaceChanged())
  );
  controller.start();
}

export function deactivate(): void {}
