import * as vscode from 'vscode';
import type { DashboardOptions } from '../github/model';
import { normalizeHosts, normalizeMaxItems, normalizeRefreshMinutes } from '../settings';

/** ghGlance.* の設定をまとめて読む */
export interface Config extends DashboardOptions {
  hosts: string[];
  ghPath: string;
  refreshMinutes: number;
  notifications: boolean;
  statusBar: boolean;
}

export function readConfig(): Config {
  const config = vscode.workspace.getConfiguration('ghGlance');
  const ghPath = config.get<string>('ghPath', 'gh').trim();
  return {
    hosts: normalizeHosts(config.get<unknown>('hosts')),
    ghPath: ghPath === '' ? 'gh' : ghPath,
    refreshMinutes: normalizeRefreshMinutes(config.get<unknown>('refreshInterval')),
    maxItems: normalizeMaxItems(config.get<unknown>('maxItems')),
    extraQualifiers: config.get<string>('extraQualifiers', ''),
    includeTeamReviewRequests: config.get<boolean>('includeTeamReviewRequests', true),
    notifications: config.get<boolean>('notifications.enabled', true),
    statusBar: config.get<boolean>('statusBar.enabled', true),
  };
}
