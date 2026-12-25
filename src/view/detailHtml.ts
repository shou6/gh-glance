import type { Artifact } from '../github/artifacts';
import type {
  DetailCheck,
  DetailComment,
  DetailReview,
  DetailThread,
  ItemDetail,
  ReviewLineComment,
} from '../github/itemDetail';
import type { PendingComment } from '../github/itemActions';
import { DiffFile, DiffLine, commentTarget, parseDiffHunk } from '../github/prDiff';
import { Translate, formatRelativeTime, reviewText } from './presentation';

/** 詳細パネルで使える操作。設定で 1 つずつオンにする */
export interface PanelActions {
  comment: boolean;
  review: boolean;
  merge: boolean;
  closeReopen: boolean;
  labels: boolean;
  reviewers: boolean;
  assignees: boolean;
  titleAndDraft: boolean;
  reviewThreads: boolean;
}

/** webview の HTML に要る値 */
export interface HtmlContext {
  /** script に付ける nonce。これ以外のスクリプトは CSP で止める */
  nonce: string;
  /** webview.cspSource */
  cspSource: string;
  now: Date;
  /** 操作が終わった後の表示。入力欄に残しておいた書きかけを消す */
  resetDrafts?: boolean;
  /** インラインの style を許すか。HTML の Artifact を出す時だけ使う */
  allowInlineStyle?: boolean;
}

/** PR の「Artifacts」のタブに出すもの */
export interface ArtifactsView {
  items?: Artifact[];
  /** 読めなかった理由 */
  error?: string;
}

/** PR の「変更されたファイル」のタブに出すもの */
export interface ChangesView {
  /** 読み込み中と、読めなかった時は undefined */
  files?: DiffFile[];
  /** 読めなかった理由 */
  error?: string;
  /** まだ送っていない、行へのコメント */
  pending: PendingComment[];
}

/** これより長いファイルの差分は、閉じておく */
const COLLAPSE_LINES = 400;

/** スレッドとレビューのコメントに出す、対象の行までの差分の行数 */
const HUNK_TAIL_LINES = 4;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 色は VS Code のテーマの変数を使い、ライトテーマにも合わせる。状態の色はアイコンだけに付ける */
const STYLE = `
body { margin: 0; padding: 0; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); line-height: 1.5; }
a { color: var(--vscode-textLink-foreground); text-decoration: none; }
a:hover { color: var(--vscode-textLink-activeForeground); text-decoration: underline; }
code { font-family: var(--vscode-editor-font-family); font-size: 0.92em; }
/* GitHub は Markdown の表に role="table" を付けて返す。差分の表には付かない。
   panel-border は背景に近い色のテーマがあるので、線は文字の色を薄めて使う。語の途中では折り返さず、収まらない表は横にスクロールする */
table[role="table"] { border-collapse: collapse; }
table[role="table"] th, table[role="table"] td { padding: 6px 13px; border: 1px solid var(--vscode-panel-border); border-color: color-mix(in srgb, var(--vscode-foreground) 25%, transparent); overflow-wrap: break-word; }
markdown-accessiblity-table { display: block; overflow-x: auto; }
.header { padding: 20px 28px 14px; border-bottom: 1px solid var(--vscode-panel-border); display: flex; flex-direction: column; gap: 8px; }
.title-row { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 20px; }
h1 { margin: 0; font-size: 1.6em; font-weight: 600; line-height: 1.35; }
h1 .number { color: var(--vscode-descriptionForeground); font-weight: 400; }
.toolbar { display: flex; flex-wrap: wrap; gap: 2px; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; color: var(--vscode-descriptionForeground); }
.meta strong { color: var(--vscode-foreground); }
.branch { padding: 1px 6px; border-radius: 4px; background: var(--vscode-textCodeBlock-background); color: var(--vscode-textPreformat-foreground); }
.pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 10px; border-radius: 999px; font-size: 0.92em; font-weight: 600; color: #ffffff; }
.pill svg { width: 12px; height: 12px; }
.pill-open { background: #238636; }
.pill-draft { background: #6e7681; }
.pill-closed { background: #da3633; }
.pill-merged { background: #8957e5; }
.layout { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 24px 32px; padding: 20px 28px 40px; container-type: inline-size; }
.main { flex: 999 1 480px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
.rail { flex: 1 1 260px; min-width: 0; max-width: 100%; display: flex; flex-direction: column; gap: 16px; }
/* 画面の幅はスクロールバーの分だけ並びの幅とずれるので、並びの幅で判定する */
@container (min-width: 772px) {
  .rail { position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; }
  /* 高さを抑えた列の中で、欄が縮んで切れないようにする */
  .rail > * { flex-shrink: 0; }
}
section > h2 { margin: 0 0 8px; font-size: 1.05em; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.count { padding: 0 7px; border-radius: 999px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 0.85em; font-weight: 400; }
.card { border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden; }
.card + .card { margin-top: 10px; }
.card-header { display: flex; align-items: center; gap: 8px; padding: 7px 14px; background: var(--vscode-editorWidget-background); border-bottom: 1px solid var(--vscode-panel-border); color: var(--vscode-descriptionForeground); }
.card-header strong { color: var(--vscode-foreground); }
.card-header .path { color: var(--vscode-textPreformat-foreground); }
.card-body { padding: 8px 16px; overflow-wrap: anywhere; }
.card-body img { max-width: 100%; }
.card-body pre { padding: 8px; overflow-x: auto; background: var(--vscode-textCodeBlock-background); }
.thread-comment { display: flex; gap: 10px; padding: 10px 16px; }
.thread-comment + .thread-comment { border-top: 1px solid var(--vscode-panel-border); }
.thread-comment .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.thread-comment .text > :first-child { margin-top: 2px; }
.thread-comment .text > :last-child { margin-bottom: 0; }
.avatar { width: 22px; height: 22px; flex-shrink: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; color: #ffffff; }
.avatar-0 { background: #3b5b7a; }
.avatar-1 { background: #5b4a7a; }
.avatar-2 { background: #7a4a5b; }
.avatar-3 { background: #4a6b4f; }
.avatar-4 { background: #7a5f3b; }
.avatar-5 { background: #3b6b70; }
.who { color: var(--vscode-descriptionForeground); }
.who strong { color: var(--vscode-foreground); }
.tag { padding: 0 7px; border: 1px solid var(--vscode-panel-border); border-radius: 999px; font-size: 0.85em; }
.timeline { display: flex; flex-direction: column; }
.event { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--vscode-panel-border); }
.event .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.event .text img { max-width: 100%; }
.event .text pre { padding: 8px; overflow-x: auto; background: var(--vscode-textCodeBlock-background); }
.event .text > div > :first-child { margin-top: 4px; }
.event .text > div > :last-child { margin-bottom: 0; }
.empty { color: var(--vscode-descriptionForeground); }
.thread-reply { display: flex; flex-direction: column; gap: 8px; padding: 10px 16px 12px; border-top: 1px solid var(--vscode-panel-border); }
.thread-reply textarea { min-height: 56px; }
.buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
button.icon-only { width: 24px; height: 24px; padding: 0; color: var(--vscode-descriptionForeground); }
button.icon-only:hover { color: var(--vscode-foreground); }
.title-edit { margin-left: 2px; vertical-align: middle; }
details.resolved { margin-top: 12px; }
details.resolved > summary { cursor: pointer; color: var(--vscode-descriptionForeground); padding: 4px 0; }
details.resolved > .card { margin-top: 8px; opacity: 0.85; }
.line-comments { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.line-comment { border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden; }
.line-comment .path { display: block; padding: 4px 10px; background: var(--vscode-editorWidget-background); border-bottom: 1px solid var(--vscode-panel-border); color: var(--vscode-textPreformat-foreground); overflow-wrap: anywhere; }
.line-comment .body { padding: 0 10px; overflow-wrap: anywhere; }
[hidden] { display: none !important; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--vscode-panel-border); }
.tab { height: 32px; border-radius: 4px 4px 0 0; border-bottom: 2px solid transparent; color: var(--vscode-descriptionForeground); }
.tab.active { color: var(--vscode-foreground); border-bottom-color: var(--vscode-focusBorder); font-weight: 600; }
.tab-panel { display: flex; flex-direction: column; gap: 20px; }
body.wide-tab .rail { display: none; }
details.file { border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden; }
details.file + details.file { margin-top: 12px; }
details.file > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 12px; background: var(--vscode-editorWidget-background); cursor: pointer; }
details.file > summary .path { color: var(--vscode-textPreformat-foreground); overflow-wrap: anywhere; }
details.file > .empty { margin: 8px 12px; }
details.file > .artifact-body { padding: 8px 16px; border-top: 1px solid var(--vscode-panel-border); overflow-wrap: anywhere; }
.artifact-body img { max-width: 100%; }
.artifact-body pre { padding: 8px; overflow-x: auto; background: var(--vscode-textCodeBlock-background); }
/* 中の高さは分からないので、下端をつかんで変えられるようにする。背景はブラウザーと同じ白にする */
details.file > .artifact-frame { height: 70vh; min-height: 200px; resize: vertical; overflow: hidden; border-top: 1px solid var(--vscode-panel-border); }
.artifact-frame iframe { display: block; width: 100%; height: calc(100% - 14px); border: none; background: #ffffff; color-scheme: light; }
.artifact-link { margin-left: auto; }
.stat-add { color: var(--vscode-charts-green); }
.stat-del { color: var(--vscode-charts-red); }
.diff-scroll { overflow-x: auto; }
table.diff, table.hunk { width: 100%; border-collapse: collapse; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size, 0.92em); }
table.hunk { border-bottom: 1px solid var(--vscode-panel-border); }
.diff td, .hunk td { padding: 0 8px; vertical-align: top; }
.diff .num, .hunk .num { width: 1%; min-width: 3ch; text-align: right; color: var(--vscode-editorLineNumber-foreground); user-select: none; white-space: nowrap; }
.diff .code, .hunk .code { position: relative; white-space: pre-wrap; overflow-wrap: anywhere; }
.line.add { background: var(--vscode-diffEditor-insertedLineBackground, rgba(46, 160, 67, 0.15)); }
.line.del { background: var(--vscode-diffEditor-removedLineBackground, rgba(248, 81, 73, 0.15)); }
.hunk-header td { padding: 2px 8px; color: var(--vscode-descriptionForeground); background: var(--vscode-editorWidget-background); }
.sign { display: inline-block; width: 1.5ch; color: var(--vscode-descriptionForeground); user-select: none; }
button.add-comment { position: absolute; left: -22px; top: 0; width: 18px; height: 18px; padding: 0; border-radius: 4px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); opacity: 0; }
.line:hover button.add-comment, button.add-comment:focus { opacity: 1; }
.diff .code:has(> button.add-comment) { padding-left: 26px; }
.diff .code > button.add-comment { left: 4px; }
.pending-row td, .comment-form-row td { padding: 8px 12px; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
.pending { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; background: var(--vscode-editor-background); }
.pending .text { white-space: pre-wrap; overflow-wrap: anywhere; }
.comment-form { display: flex; flex-direction: column; gap: 8px; }
.review-form .count-note, .reply .note { color: var(--vscode-descriptionForeground); }
.reply { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; }
.reply label { font-weight: 600; }
.reply .buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
textarea { min-height: 84px; resize: vertical; box-sizing: border-box; padding: 8px 10px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 4px; font: inherit; }
textarea:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.status { border: 1px solid var(--vscode-panel-border); border-radius: 8px; overflow: hidden; }
.status-row { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--vscode-panel-border); }
.status-row:last-child { border-bottom: none; }
.status-row > svg { flex-shrink: 0; margin-top: 2px; }
.status-row .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.status-row .sub { color: var(--vscode-descriptionForeground); }
.checks { display: flex; flex-direction: column; gap: 2px; }
.check { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: 4px; background: var(--vscode-textCodeBlock-background); }
.check .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-actions { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; background: var(--vscode-editorWidget-background); }
.note { color: var(--vscode-descriptionForeground); font-size: 0.92em; }
.facts { border-top: 1px solid var(--vscode-panel-border); }
.fact { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-bottom: 1px solid var(--vscode-panel-border); min-width: 0; }
.fact-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 24px; }
.fact-head .label { color: var(--vscode-descriptionForeground); font-weight: 600; white-space: nowrap; }
.fact .value { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.label-chip { display: inline-block; max-width: 100%; box-sizing: border-box; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 8px; border-radius: 999px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 0.9em; }
.icon-failure { color: var(--vscode-charts-red); }
.icon-pending { color: var(--vscode-charts-yellow); }
.icon-success { color: var(--vscode-charts-green); }
.icon-neutral { color: var(--vscode-descriptionForeground); }
button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 10px; border: none; border-radius: 4px; color: var(--vscode-foreground); background: transparent; font: inherit; cursor: pointer; }
button:hover { background: var(--vscode-toolbar-hoverBackground); }
button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button.primary:hover { background: var(--vscode-button-hoverBackground); }
button.merge { height: 30px; color: #ffffff; background: #238636; font-weight: 600; }
button.merge:hover { background: #2ea043; }
button.outline { height: 30px; border: 1px solid var(--vscode-panel-border); }
button.danger { color: var(--vscode-errorForeground); }
button:disabled { opacity: 0.5; cursor: default; }
button svg { width: 14px; height: 14px; }
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
// 表示を作り直しても、開いていたタブ、スクロールの位置、書きかけの文を戻す
const state = vscode.getState() || {};
state.scroll = state.scroll || {};
state.drafts = document.body.dataset.resetDrafts === 'true' ? {} : state.drafts || {};
const save = () => vscode.setState(state);
const tabs = [...document.querySelectorAll('.tab[data-tab]')];
function showTab(name) {
  if (!tabs.some((tab) => tab.dataset.tab === name)) {
    return;
  }
  for (const tab of tabs) {
    tab.classList.toggle('active', tab.dataset.tab === name);
    tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.hidden = panel.dataset.panel !== name;
  }
  document.body.classList.toggle('wide-tab', name !== 'conversation');
  state.tab = name;
  save();
}
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    state.scroll[state.tab || 'conversation'] = window.scrollY;
    showTab(tab.dataset.tab);
    window.scrollTo(0, state.scroll[tab.dataset.tab] || 0);
  });
}
if (tabs.length > 0) {
  showTab(state.tab || 'conversation');
}
window.scrollTo(0, state.scroll[state.tab || 'conversation'] || 0);
let scrollQueued = false;
window.addEventListener('scroll', () => {
  if (!scrollQueued) {
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      state.scroll[state.tab || 'conversation'] = window.scrollY;
      save();
    });
  }
});
for (const input of document.querySelectorAll('textarea[id]')) {
  if (state.drafts[input.id]) {
    input.value = state.drafts[input.id];
  }
  input.addEventListener('input', () => {
    state.drafts[input.id] = input.value;
    save();
  });
}
save();
for (const button of document.querySelectorAll('button[data-action]')) {
  button.addEventListener('click', () => {
    const thread = button.dataset.thread;
    // スレッドのボタンは、そのスレッドの入力欄の文字を送る
    const input = thread
      ? [...document.querySelectorAll('textarea[data-thread-body]')].find((t) => t.dataset.threadBody === thread)
      : document.getElementById(button.dataset.input || 'body');
    vscode.postMessage({
      action: button.dataset.action,
      body: input ? input.value : '',
      thread,
      pending: button.dataset.pending,
    });
  });
}
// 行のボタンで、その行の下にコメントの入力欄を開く
const files = document.querySelector('[data-panel="files"]');
for (const add of document.querySelectorAll('button.add-comment')) {
  add.addEventListener('click', () => {
    const row = add.closest('tr');
    const next = row.nextElementSibling;
    if (next && next.classList.contains('comment-form-row')) {
      next.querySelector('textarea').focus();
      return;
    }
    const form = document.createElement('tr');
    form.className = 'comment-form-row';
    const cell = document.createElement('td');
    cell.colSpan = 3;
    const box = document.createElement('div');
    box.className = 'comment-form';
    const text = document.createElement('textarea');
    text.placeholder = files.dataset.placeholder;
    text.setAttribute('aria-label', files.dataset.placeholder);
    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    const cancel = document.createElement('button');
    cancel.textContent = files.dataset.cancel;
    cancel.addEventListener('click', () => form.remove());
    const submit = document.createElement('button');
    submit.className = 'primary';
    submit.textContent = files.dataset.add;
    submit.addEventListener('click', () => {
      if (text.value.trim() === '') {
        text.focus();
        return;
      }
      vscode.postMessage({
        action: 'addPending',
        file: add.dataset.file,
        side: add.dataset.side,
        line: add.dataset.line,
        body: text.value,
      });
    });
    buttons.append(cancel, submit);
    box.append(text, buttons);
    cell.append(box);
    form.append(cell);
    row.after(form);
    text.focus();
  });
}
window.addEventListener('message', (event) => {
  const message = event.data;
  if (message && message.type === 'busy') {
    for (const button of document.querySelectorAll('button[data-action]')) {
      button.disabled = message.busy === true;
    }
  }
});
`;

function page(title: string, content: string, context: HtmlContext): string {
  const csp = [
    "default-src 'none'",
    'img-src https: data: ' + context.cspSource,
    context.allowInlineStyle
      ? "style-src 'unsafe-inline'"
      : "style-src 'nonce-" + context.nonce + "'",
    "script-src 'nonce-" + context.nonce + "'",
  ].join('; ');
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style nonce="${context.nonce}">${STYLE}</style>
</head>
<body${context.resetDrafts ? ' data-reset-drafts="true"' : ''}>
${content}
<script nonce="${context.nonce}">${SCRIPT}</script>
</body>
</html>`;
}

/** 16×16 の線のアイコン。currentColor で色を付ける */
const ICONS = {
  pullRequest:
    '<circle cx="4" cy="3.5" r="1.5"/><circle cx="4" cy="12.5" r="1.5"/><circle cx="12" cy="12.5" r="1.5"/><path d="M4 5v6M12 11V7a2 2 0 0 0-2-2H7"/>',
  issue: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="1"/>',
  refresh: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/>',
  external:
    '<path d="M9 2.5h4.5V7M13.5 2.5 7 9M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
  copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V3.5A1 1 0 0 1 4 2.5h6.5"/>',
  branch:
    '<circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="6" r="1.5"/><path d="M4.5 5v6M11.5 7.5c0 2.5-3 2.5-7 3.5"/>',
  sparkle: '<path d="M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8l5.1-1.4z"/>',
  failure: '<circle cx="8" cy="8" r="6.5"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5"/>',
  pending: '<circle cx="8" cy="8" r="6.5"/><path d="M8 4.5V8l2.5 1.5"/>',
  success: '<circle cx="8" cy="8" r="6.5"/><path d="M5 8.2l2 2 4-4.2"/>',
  neutral: '<circle cx="8" cy="8" r="6.5"/><path d="M5 8h6"/>',
  pencil: '<path d="M10.5 2.5l3 3L6 13H3v-3z"/><path d="M9 4l3 3"/>',
  gear: '<circle cx="8" cy="8" r="2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
  file: '<path d="M3.5 1.5h6l3 3v10h-9z"/><path d="M9.5 1.5v3h3"/>',
};

function icon(name: keyof typeof ICONS, size = 14, className = ''): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"${
    className === '' ? '' : ` class="${className}"`
  }>${ICONS[name]}</svg>`;
}

function button(
  action: string,
  label: string,
  options: {
    className?: string;
    icon?: keyof typeof ICONS;
    thread?: string;
    iconOnly?: boolean;
    /** 送る文を読む入力欄の id。既定は body */
    input?: string;
  } = {}
): string {
  if (options.iconOnly && options.icon) {
    const name = escapeHtml(label);
    const classes = ['icon-only', options.className ?? ''].join(' ').trim();
    return `<button data-action="${action}" class="${classes}" aria-label="${name}" title="${name}">${icon(options.icon)}</button>`;
  }
  const className = options.className ? ` class="${options.className}"` : '';
  const thread = options.thread ? ` data-thread="${escapeHtml(options.thread)}"` : '';
  const input = options.input ? ` data-input="${escapeHtml(options.input)}"` : '';
  const prefix = options.icon ? icon(options.icon) : '';
  return `<button data-action="${action}"${input}${className}${thread}>${prefix}${escapeHtml(label)}</button>`;
}

/** 頭文字の丸の色の数。CSP でインラインの style を止めているので、色はクラスで付ける */
const AVATAR_COLOR_COUNT = 6;

/** 作成者の頭文字の丸。色は名前から決める */
function avatar(author: string | undefined): string {
  const name = author ?? 'ghost';
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return `<span class="avatar avatar-${hash % AVATAR_COLOR_COUNT}" aria-hidden="true">${escapeHtml(
    name.charAt(0).toUpperCase()
  )}</span>`;
}

function when(t: Translate, iso: string, now: Date): string {
  const text = formatRelativeTime(t, iso, now);
  return text === '' ? '' : ' · ' + escapeHtml(text);
}

function stateLabel(t: Translate, detail: ItemDetail): string {
  switch (detail.state) {
    case 'OPEN':
      return detail.isDraft ? t('Draft') : t('Open');
    case 'CLOSED':
      return t('Closed');
    case 'MERGED':
      return t('Merged');
  }
}

function statePill(t: Translate, detail: ItemDetail): string {
  const variant =
    detail.state === 'OPEN' ? (detail.isDraft ? 'draft' : 'open') : detail.state.toLowerCase();
  return `<span class="pill pill-${variant}">${icon(
    detail.kind === 'issue' ? 'issue' : 'pullRequest',
    12
  )}${escapeHtml(stateLabel(t, detail))}</span>`;
}

function reviewStateText(t: Translate, state: string): string {
  switch (state) {
    case 'APPROVED':
      return t('Approved');
    case 'CHANGES_REQUESTED':
      return t('Changes requested');
    case 'DISMISSED':
      return t('Dismissed');
    default:
      return t('Commented');
  }
}

function bodyCard(t: Translate, detail: ItemDetail, now: Date): string {
  const body =
    detail.bodyHtml.trim() === ''
      ? `<p class="empty">${escapeHtml(t('No description provided.'))}</p>`
      : detail.bodyHtml;
  return `<div class="card"><div class="card-header">${avatar(detail.author)}<strong>${escapeHtml(
    detail.author ?? 'ghost'
  )}</strong><span>${when(t, detail.createdAt, now)}</span></div><div class="card-body">${body}</div></div>`;
}

function threadsSection(
  t: Translate,
  unresolved: DetailThread[],
  resolved: DetailThread[],
  actions: PanelActions,
  now: Date
): string {
  if (unresolved.length + resolved.length === 0) {
    return '';
  }
  // 解決済みのスレッドは返信の欄を付けず、折りたたんでおく
  const cardsOf = (threads: DetailThread[], replyable: boolean) =>
    threads
      .map((thread) => {
        const location = escapeHtml(
          thread.path + (thread.line === undefined ? '' : ':' + thread.line)
        );
        const outdated = thread.isOutdated
          ? ` <span class="tag">${escapeHtml(t('Outdated'))}</span>`
          : '';
        const comments = thread.comments
          .map(
            (c) =>
              `<div class="thread-comment">${avatar(c.author)}<div class="text"><div class="who"><strong>${escapeHtml(
                c.author ?? 'ghost'
              )}</strong>${when(t, c.createdAt, now)}</div>${c.bodyHtml}</div></div>`
          )
          .join('');
        const reply =
          replyable && actions.reviewThreads && thread.id !== ''
            ? `<div class="thread-reply"><textarea data-thread-body="${escapeHtml(
                thread.id
              )}" aria-label="${escapeHtml(t('Reply'))}" placeholder="${escapeHtml(
                t('Reply...')
              )}"></textarea><div class="buttons">${[
                button('resolveThread', t('Resolve'), { thread: thread.id }),
                button('replyAndResolve', t('Reply and Resolve'), { thread: thread.id }),
                button('replyThread', t('Reply'), { className: 'primary', thread: thread.id }),
              ].join('')}</div></div>`
            : '';
        return `<div class="card"><div class="card-header">${icon('file', 13)}<code class="path">${location}</code>${outdated}</div>${hunkTable(thread.diffHunk)}${comments}${reply}</div>`;
      })
      .join('');
  const open = unresolved.length
    ? `<h2>${escapeHtml(t('Unresolved Review Comments'))} <span class="count">${
        unresolved.length
      }</span></h2>${cardsOf(unresolved, true)}`
    : '';
  const closed = resolved.length
    ? `<details class="resolved"><summary>${escapeHtml(
        t('{0} resolved review comments', resolved.length)
      )}</summary>${cardsOf(resolved, false)}</details>`
    : '';
  return `<section>${open}${closed}</section>`;
}

type TimelineEntry =
  { kind: 'comment'; entry: DetailComment } | { kind: 'review'; entry: DetailReview };

/** 差分の 1 行。行にコメントできる時は、コメントのボタンを付ける */
function diffRow(line: DiffLine, comment?: { label: string; file: number }): string {
  const sign = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ';
  let button = '';
  if (comment) {
    const target = commentTarget(line);
    const label = escapeHtml(comment.label);
    button = `<button class="add-comment" data-file="${comment.file}" data-side="${target.side}" data-line="${target.line}" aria-label="${label}" title="${label}">+</button>`;
  }
  return `<tr class="line ${line.kind}"><td class="num">${line.oldLine ?? ''}</td><td class="num">${
    line.newLine ?? ''
  }</td><td class="code">${button}<span class="sign">${sign}</span>${escapeHtml(line.text)}</td></tr>`;
}

/** 行へのコメントの対象の行までの差分。最後の数行だけを出す */
function hunkTable(diffHunk: string | undefined): string {
  const lines = parseDiffHunk(diffHunk ?? '').slice(-HUNK_TAIL_LINES);
  return lines.length
    ? `<div class="diff-scroll"><table class="hunk"><tbody>${lines.map((line) => diffRow(line)).join('')}</tbody></table></div>`
    : '';
}

function lineCommentsHtml(comments: ReviewLineComment[]): string {
  if (comments.length === 0) {
    return '';
  }
  return `<div class="line-comments">${comments
    .map(
      (c) =>
        `<div class="line-comment"><code class="path">${escapeHtml(
          c.path + (c.line === undefined ? '' : ':' + c.line)
        )}</code>${hunkTable(c.diffHunk)}<div class="body">${c.bodyHtml}</div></div>`
    )
    .join('')}</div>`;
}

function timelineSection(t: Translate, detail: ItemDetail, now: Date): string {
  const entries: TimelineEntry[] = [
    ...detail.reviews.map((entry): TimelineEntry => ({ kind: 'review', entry })),
    ...detail.comments.map((entry): TimelineEntry => ({ kind: 'comment', entry })),
  ].sort((a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt));
  const items = entries.length
    ? entries
        .map(({ kind, entry }) => {
          const tag =
            kind === 'review'
              ? ` <span class="tag">${escapeHtml(reviewStateText(t, (entry as DetailReview).state))}</span>`
              : '';
          return `<div class="event">${avatar(entry.author)}<div class="text"><div class="who"><strong>${escapeHtml(
            entry.author ?? 'ghost'
          )}</strong>${tag}${when(t, entry.createdAt, now)}</div><div>${entry.bodyHtml}</div>${
            kind === 'review' ? lineCommentsHtml((entry as DetailReview).comments) : ''
          }</div></div>`;
        })
        .join('')
    : `<p class="empty">${escapeHtml(t('No comments yet.'))}</p>`;
  return `<section><h2>${escapeHtml(t('Conversation'))}</h2><div class="timeline">${items}</div></section>`;
}

function statusRow(state: DetailCheck['state'], title: string, sub: string, extra = ''): string {
  return `<div class="status-row">${icon(state, 16, 'icon-' + state)}<div class="text"><div><strong>${escapeHtml(
    title
  )}</strong>${sub === '' ? '' : `<div class="sub">${escapeHtml(sub)}</div>`}</div>${extra}</div></div>`;
}

function checksRow(t: Translate, checks: DetailCheck[]): string {
  if (checks.length === 0) {
    return statusRow('neutral', t('No checks'), '');
  }
  const failed = checks.filter((c) => c.state === 'failure');
  const pending = checks.filter((c) => c.state === 'pending');
  // 失敗と実行中のチェックだけを並べる。すべて通った時は数だけを出す
  const shown = [...failed, ...pending];
  const list = shown.length
    ? `<div class="checks">${shown
        .map((check) => {
          const name = `<span class="name">${escapeHtml(check.name)}</span>`;
          const link = check.url
            ? `<a href="${escapeHtml(check.url)}">${escapeHtml(t('Details'))}</a>`
            : '';
          return `<div class="check">${icon(check.state, 12, 'icon-' + check.state)}${name}${link}</div>`;
        })
        .join('')}</div>`
    : '';
  if (failed.length > 0) {
    return statusRow(
      'failure',
      t('CI failed'),
      t('{0} of {1} checks failed', failed.length, checks.length),
      list
    );
  }
  if (pending.length > 0) {
    return statusRow(
      'pending',
      t('CI running'),
      t('{0} of {1} checks running', pending.length, checks.length),
      list
    );
  }
  return statusRow('success', t('All checks passed'), t('{0} checks', checks.length));
}

function reviewRow(t: Translate, detail: ItemDetail): string {
  const unresolved = detail.unresolvedThreads.length;
  const sub = unresolved > 0 ? t('{0} unresolved review comments', unresolved) : '';
  switch (detail.reviewDecision) {
    case 'APPROVED':
      return statusRow('success', t('Approved'), sub);
    case 'CHANGES_REQUESTED':
      return statusRow('failure', t('Changes requested'), sub);
    case 'REVIEW_REQUIRED':
      return statusRow('pending', t('Review required'), sub);
    default:
      return statusRow('neutral', t('No review required'), sub);
  }
}

function mergeRow(t: Translate, detail: ItemDetail): string {
  const base = detail.baseRefName ?? '';
  switch (detail.mergeable) {
    case 'CONFLICTING':
      return statusRow('failure', t('Conflicts'), t('Resolve the conflicts with {0}', base));
    case 'MERGEABLE':
      return statusRow('success', t('No conflicts'), t('Can be merged into {0}', base));
    default:
      return statusRow('neutral', t('Checking for conflicts'), '');
  }
}

/** 右の列。PR はマージできるかの状態、その下に GitHub を変える操作と、ラベルなど */
function railSection(t: Translate, detail: ItemDetail, actions: PanelActions): string {
  const isPr = detail.kind === 'pullRequest';
  const isOpen = detail.state === 'OPEN';
  const rows: string[] = [];
  if (isPr) {
    rows.push(checksRow(t, detail.checks));
    if (isOpen) {
      rows.push(reviewRow(t, detail), mergeRow(t, detail));
    }
  }
  const buttons: string[] = [];
  if (actions.merge && isPr && isOpen && !detail.isDraft) {
    buttons.push(button('merge', t('Merge...'), { className: 'merge' }));
  }
  if (actions.closeReopen && isOpen) {
    buttons.push(
      button('close', isPr ? t('Close Pull Request') : t('Close Issue'), {
        className: 'outline danger',
      })
    );
  }
  if (actions.closeReopen && detail.state === 'CLOSED') {
    buttons.push(
      button('reopen', isPr ? t('Reopen Pull Request') : t('Reopen Issue'), {
        className: 'outline',
      })
    );
  }
  if (actions.titleAndDraft && isPr && isOpen) {
    buttons.push(
      detail.isDraft
        ? button('markReady', t('Ready for Review'), { className: 'outline' })
        : button('convertToDraft', t('Convert to Draft'), { className: 'outline' })
    );
  }
  if (actions.review && isPr && isOpen && detail.viewerDidAuthor) {
    buttons.push(
      `<span class="note">${escapeHtml(t('You cannot approve or request changes on your own pull request.'))}</span>`
    );
  }
  const status =
    rows.length + buttons.length === 0
      ? ''
      : `<div class="status">${rows.join('')}${
          buttons.length ? `<div class="status-actions">${buttons.join('')}</div>` : ''
        }</div>`;
  const chips = (values: string[]) =>
    values.length
      ? values.map((value) => `<span class="label-chip">${escapeHtml(value)}</span>`).join('')
      : escapeHtml(t('None'));
  const fact = (label: string, value: string, edit?: string) =>
    `<div class="fact"><div class="fact-head"><span class="label">${escapeHtml(label)}</span>${
      edit ? button(edit, t('Edit {0}', label), { icon: 'gear', iconOnly: true }) : ''
    }</div><div class="value">${value}</div></div>`;
  const factRows = [
    fact(t('Labels'), chips(detail.labels), actions.labels ? 'editLabels' : undefined),
    fact(t('Assignees'), chips(detail.assignees), actions.assignees ? 'editAssignees' : undefined),
  ];
  if (isPr) {
    factRows.push(
      fact(
        t('Reviewers'),
        chips(detail.reviewRequests),
        actions.reviewers && isOpen ? 'editReviewers' : undefined
      )
    );
  }
  factRows.push(fact(t('Repository'), escapeHtml(detail.repository)));
  const facts = `<div class="facts">${factRows.join('')}</div>`;
  return `<aside class="rail">${status}${facts}</aside>`;
}

/** 保留中のコメント 1 つ。本文は書いたままの文字として出す */
function pendingRow(t: Translate, comment: PendingComment): string {
  return `<tr class="pending-row"><td colspan="3"><div class="pending"><div class="who"><span class="tag">${escapeHtml(
    t('Pending')
  )}</span></div><div class="text">${escapeHtml(comment.body)}</div><div class="buttons"><button data-action="removePending" data-pending="${
    comment.id
  }">${escapeHtml(t('Delete'))}</button></div></div></td></tr>`;
}

function fileStatus(t: Translate, file: DiffFile): string {
  switch (file.status) {
    case 'added':
      return t('Added');
    case 'deleted':
      return t('Deleted');
    case 'renamed':
      return t('Renamed from {0}', file.oldPath ?? '');
    default:
      return '';
  }
}

/** ファイル 1 つ分の差分。行にコメントできる時はボタンを付け、保留中のコメントを行の下に出す */
function fileDiff(
  t: Translate,
  file: DiffFile,
  index: number,
  canComment: boolean,
  pending: PendingComment[]
): string {
  const status = fileStatus(t, file);
  const lineCount = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
  const summary = `<summary><code class="path">${escapeHtml(file.path)}</code>${
    status === '' ? '' : `<span class="tag">${escapeHtml(status)}</span>`
  }<span class="stat-add">+${file.additions}</span><span class="stat-del">-${file.deletions}</span></summary>`;
  let body: string;
  if (file.binary) {
    body = `<p class="empty">${escapeHtml(t('Binary file not shown'))}</p>`;
  } else if (file.hunks.length === 0) {
    body = `<p class="empty">${escapeHtml(t('No changes to show'))}</p>`;
  } else {
    const rows = file.hunks
      .map(
        (hunk) =>
          `<tr class="hunk-header"><td colspan="3">${escapeHtml(hunk.header)}</td></tr>` +
          hunk.lines
            .map((line) => {
              const target = commentTarget(line);
              const notes = pending
                .filter(
                  (c) => c.path === file.path && c.side === target.side && c.line === target.line
                )
                .map((c) => pendingRow(t, c))
                .join('');
              return (
                diffRow(
                  line,
                  canComment ? { label: t('Comment on this line'), file: index } : undefined
                ) + notes
              );
            })
            .join('')
      )
      .join('');
    body = `<div class="diff-scroll"><table class="diff"><tbody>${rows}</tbody></table></div>`;
  }
  return `<details class="file"${lineCount > COLLAPSE_LINES ? '' : ' open'}>${summary}${body}</details>`;
}

/** 行へのコメントとまとめてレビューを送る欄 */
function reviewForm(t: Translate, detail: ItemDetail, pending: PendingComment[]): string {
  const buttons = [
    ...(detail.viewerDidAuthor
      ? []
      : [
          button('requestChanges', t('Request Changes'), { input: 'review-body' }),
          button('approve', t('Approve'), { input: 'review-body' }),
        ]),
    button('reviewComment', t('Comment as Review'), { className: 'primary', input: 'review-body' }),
  ];
  return `<div class="reply review-form"><label for="review-body">${escapeHtml(
    t('Finish Your Review')
  )}</label><span class="count-note">${escapeHtml(
    t('{0} pending comments', pending.length)
  )}</span><textarea id="review-body" placeholder="${escapeHtml(
    t('Leave a comment')
  )}"></textarea><div class="buttons">${buttons.join('')}</div></div>`;
}

/** 「変更されたファイル」のタブの中身 */
function filesSection(
  t: Translate,
  detail: ItemDetail,
  actions: PanelActions,
  changes: ChangesView
): string {
  if (changes.error !== undefined) {
    return `<p class="empty">${escapeHtml(t('Could not load the changes: {0}', changes.error))}</p>`;
  }
  if (!changes.files) {
    return `<p class="empty">${escapeHtml(t('Loading changes...'))}</p>`;
  }
  if (changes.files.length === 0) {
    return `<p class="empty">${escapeHtml(t('No changes to show'))}</p>`;
  }
  const canComment = actions.review && detail.state === 'OPEN';
  const form = canComment ? reviewForm(t, detail, changes.pending) : '';
  const files = changes.files
    .map((file, index) => fileDiff(t, file, index, canComment, changes.pending))
    .join('');
  return `${form}<div class="files">${files}</div>`;
}

function replySection(
  t: Translate,
  detail: ItemDetail,
  actions: PanelActions,
  pending: PendingComment[]
): string {
  const isPr = detail.kind === 'pullRequest';
  const canReview = actions.review && isPr && detail.state === 'OPEN' && !detail.viewerDidAuthor;
  const buttons = [
    ...(canReview
      ? [button('requestChanges', t('Request Changes')), button('approve', t('Approve'))]
      : []),
    ...(actions.review && isPr && detail.state === 'OPEN'
      ? [button('reviewComment', t('Comment as Review'))]
      : []),
    ...(actions.comment ? [button('comment', t('Comment'), { className: 'primary' })] : []),
  ];
  if (buttons.length === 0) {
    return '';
  }
  const note =
    actions.review && isPr && detail.state === 'OPEN' && pending.length > 0
      ? `<span class="note">${escapeHtml(
          t('{0} pending comments will be sent with the review.', pending.length)
        )}</span>`
      : '';
  return `<div class="reply"><label for="body">${escapeHtml(
    actions.comment ? t('Add a Comment') : t('Review')
  )}</label>${note}<textarea id="body" placeholder="${escapeHtml(
    t('Leave a comment')
  )}"></textarea><div class="buttons">${buttons.join('')}</div></div>`;
}

/**
 * Artifact 1 つ。HTML は他人が書いたもので無害化されていないので、sandbox を空にした iframe に入れ、
 * スクリプト、フォーム、パネルへのアクセスを止める
 */
function artifactHtml(t: Translate, artifact: Artifact, prUrl: string, now: Date): string {
  const name = escapeHtml(artifact.name);
  const url = escapeHtml(prUrl + '/artifacts/' + artifact.number);
  const summary = `<summary><strong>${name}</strong><span class="who">${escapeHtml(
    artifact.author ?? 'ghost'
  )}${when(t, artifact.updatedAt, now)}</span><a class="artifact-link" href="${url}">${escapeHtml(
    t('Open in Browser')
  )}</a></summary>`;
  const body =
    artifact.kind === 'html'
      ? `<div class="artifact-frame"><iframe sandbox="" title="${name}" srcdoc="${escapeHtml(
          artifact.source
        )}"></iframe></div>`
      : `<div class="artifact-body">${
          artifact.bodyHtml ?? `<pre>${escapeHtml(artifact.source)}</pre>`
        }</div>`;
  return `<details class="file" open>${summary}${body}</details>`;
}

/** 「Artifacts」のタブの中身 */
function artifactsSection(
  t: Translate,
  artifacts: ArtifactsView,
  prUrl: string,
  now: Date
): string {
  if (artifacts.error !== undefined) {
    return `<p class="empty">${escapeHtml(
      t('Could not load the artifacts: {0}', artifacts.error)
    )}</p>`;
  }
  const items = artifacts.items ?? [];
  if (items.length === 0) {
    return `<p class="empty">${escapeHtml(t('No artifacts for the latest commit'))}</p>`;
  }
  return `<div>${items.map((item) => artifactHtml(t, item, prUrl, now)).join('')}</div>`;
}

/** PR の「やり取り」「変更されたファイル」「Artifacts」のタブ */
function tabsHtml(t: Translate, changes: ChangesView, artifacts?: ArtifactsView): string {
  const artifactCount = artifacts?.items
    ? ` <span class="count">${artifacts.items.length}</span>`
    : '';
  const artifactTab = artifacts
    ? `<button class="tab" role="tab" data-tab="artifacts">${escapeHtml(t('Artifacts'))}${artifactCount}</button>`
    : '';
  const count = changes.files ? ` <span class="count">${changes.files.length}</span>` : '';
  return `<nav class="tabs" role="tablist"><button class="tab active" role="tab" data-tab="conversation">${escapeHtml(
    t('Conversation')
  )}</button><button class="tab" role="tab" data-tab="files">${escapeHtml(
    t('Files Changed')
  )}${count}</button>${artifactTab}</nav>`;
}

/** 詳細パネルの HTML。GitHub の本文は GitHub が整えた HTML をそのまま入れる */
export function renderDetailHtml(
  t: Translate,
  detail: ItemDetail,
  actions: PanelActions,
  context: HtmlContext,
  changes: ChangesView = { pending: [] },
  artifacts?: ArtifactsView
): string {
  const isPr = detail.kind === 'pullRequest';
  const isOpen = detail.state === 'OPEN';

  const toolbar = [
    button('refresh', t('Refresh'), { icon: 'refresh' }),
    button('openInBrowser', t('Open in Browser'), { icon: 'external' }),
    button('copyUrl', t('Copy URL'), { icon: 'copy' }),
  ];
  if (isPr && isOpen) {
    toolbar.push(button('checkout', t('Check Out Pull Request'), { icon: 'branch' }));
  }
  toolbar.push(button('askAi', t('Ask AI'), { className: 'primary', icon: 'sparkle' }));

  const meta = [
    statePill(t, detail),
    `<span><strong>${escapeHtml(detail.author ?? 'ghost')}</strong></span>`,
  ];
  if (isPr && detail.headRefName && detail.baseRefName) {
    meta.push(
      `<span><code class="branch">${escapeHtml(detail.headRefName)}</code> → <code class="branch">${escapeHtml(
        detail.baseRefName
      )}</code></span>`
    );
  }
  const created = formatRelativeTime(t, detail.createdAt, context.now);
  if (created !== '') {
    meta.push(`<span>${escapeHtml(created)}</span>`);
  }

  const content = `<header class="header">
<div class="title-row"><h1>${escapeHtml(detail.title)} <span class="number">#${detail.number}</span>${
    actions.titleAndDraft
      ? button('editTitle', t('Edit Title'), {
          className: 'title-edit',
          icon: 'pencil',
          iconOnly: true,
        })
      : ''
  }</h1><div class="toolbar">${toolbar.join('')}</div></div>
<div class="meta">${meta.join('')}</div>
</header>
<div class="layout">
<main class="main">
${isPr ? tabsHtml(t, changes, artifacts) : ''}
<div class="tab-panel" data-panel="conversation">
${bodyCard(t, detail, context.now)}
${isPr ? threadsSection(t, detail.unresolvedThreads, detail.resolvedThreads, actions, context.now) : ''}
${timelineSection(t, detail, context.now)}
${replySection(t, detail, actions, changes.pending)}
</div>
${
  isPr
    ? `<div class="tab-panel" data-panel="files" hidden data-placeholder="${escapeHtml(
        t('Write a comment on this line')
      )}" data-cancel="${escapeHtml(t('Cancel'))}" data-add="${escapeHtml(
        t('Add Review Comment')
      )}">${filesSection(t, detail, actions, changes)}</div>`
    : ''
}
${
  isPr && artifacts
    ? `<div class="tab-panel" data-panel="artifacts" hidden>${artifactsSection(
        t,
        artifacts,
        detail.url,
        context.now
      )}</div>`
    : ''
}
</main>
${railSection(t, detail, actions)}
</div>`;
  // srcdoc の iframe はパネルの CSP を引き継ぐ。インラインの style を許さないと、HTML の見た目が崩れる
  const allowInlineStyle =
    isPr && (artifacts?.items ?? []).some((artifact) => artifact.kind === 'html');
  return page('#' + detail.number + ' ' + detail.title, content, { ...context, allowInlineStyle });
}

/** 読み込み中やエラーの時の HTML */
export function renderMessageHtml(title: string, message: string, context: HtmlContext): string {
  return page(
    title,
    `<header class="header"><h1>${escapeHtml(title)}</h1></header><div class="layout"><p>${escapeHtml(
      message
    )}</p></div>`,
    context
  );
}
