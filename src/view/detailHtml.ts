import type { ItemDetail } from '../github/itemDetail';
import type { Translate } from './presentation';

/** 詳細パネルで使える操作。設定で 1 つずつオンにする */
export interface PanelActions {
  comment: boolean;
  review: boolean;
  merge: boolean;
  closeReopen: boolean;
}

/** webview の HTML に要る値 */
export interface HtmlContext {
  /** script に付ける nonce。これ以外のスクリプトは CSP で止める */
  nonce: string;
  /** webview.cspSource */
  cspSource: string;
  now: Date;
}

/** 詳細パネルの HTML。GitHub の本文は GitHub が整えた HTML をそのまま入れる */
export function renderDetailHtml(
  _t: Translate,
  _detail: ItemDetail,
  _actions: PanelActions,
  _context: HtmlContext
): string {
  throw new Error('not implemented');
}

/** 読み込み中やエラーの時の HTML */
export function renderMessageHtml(_title: string, _message: string, _context: HtmlContext): string {
  throw new Error('not implemented');
}
