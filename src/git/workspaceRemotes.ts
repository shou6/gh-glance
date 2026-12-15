import * as vscode from 'vscode';
import { execFileRunner } from '../github/processRunner';
import { RepoRef, parseGitRemotes } from './remotes';

/** フォルダーの git remote にある GitHub らしいリポジトリ */
export async function remotesOf(folder: vscode.WorkspaceFolder): Promise<RepoRef[]> {
  try {
    const result = await execFileRunner('git', ['-C', folder.uri.fsPath, 'remote', '-v']);
    return result.code === 0 ? parseGitRemotes(result.stdout) : [];
  } catch {
    // git が無い時など。一致しないものとして扱う
    return [];
  }
}

/** 開いているすべてのフォルダーの remote にあるリポジトリ */
export async function workspaceRepos(): Promise<RepoRef[]> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const lists = await Promise.all(folders.map((folder) => remotesOf(folder)));
  return lists.flat();
}
