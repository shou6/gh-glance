import type { DetailCheck, DetailComment, DetailThread, ItemDetail } from '../github/itemDetail';
import { Translate, formatRelativeTime, reviewText } from './presentation';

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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STYLE = `
body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 0 20px 40px; max-width: 980px; }
a { color: var(--vscode-textLink-foreground); }
h1 { font-size: 1.5em; margin: 16px 0 4px; }
h2 { font-size: 1.1em; margin: 28px 0 8px; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 4px; }
.meta { color: var(--vscode-descriptionForeground); margin-bottom: 8px; }
.badge { display: inline-block; padding: 1px 8px; border-radius: 10px; margin-right: 6px; font-size: 0.9em; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.state-OPEN { background: var(--vscode-charts-green); color: #fff; }
.state-CLOSED { background: var(--vscode-charts-red); color: #fff; }
.state-MERGED { background: var(--vscode-charts-purple); color: #fff; }
.toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0; }
button { font-family: inherit; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); border: none; padding: 4px 10px; cursor: pointer; border-radius: 2px; }
button:hover { background: var(--vscode-button-secondaryHoverBackground); }
button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button.primary:hover { background: var(--vscode-button-hoverBackground); }
button:disabled { opacity: 0.5; cursor: default; }
.card { border: 1px solid var(--vscode-panel-border); border-radius: 4px; margin: 8px 0; }
.card-header { padding: 6px 10px; background: var(--vscode-sideBarSectionHeader-background); color: var(--vscode-descriptionForeground); }
.card-body { padding: 4px 12px; overflow-wrap: anywhere; }
.card-body img { max-width: 100%; }
.card-body pre { background: var(--vscode-textCodeBlock-background); padding: 8px; overflow-x: auto; }
.checks { list-style: none; padding: 0; }
.checks li { padding: 2px 0; }
.check-success { color: var(--vscode-charts-green); }
.check-failure { color: var(--vscode-charts-red); }
.check-pending { color: var(--vscode-charts-yellow); }
.check-neutral { color: var(--vscode-descriptionForeground); }
textarea { width: 100%; min-height: 90px; box-sizing: border-box; font-family: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); padding: 6px; }
.empty { color: var(--vscode-descriptionForeground); }
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
const textarea = document.getElementById('body');
for (const button of document.querySelectorAll('button[data-action]')) {
  button.addEventListener('click', () => {
    vscode.postMessage({ action: button.dataset.action, body: textarea ? textarea.value : '' });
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
    "style-src 'nonce-" + context.nonce + "'",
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
<body>
${content}
<script nonce="${context.nonce}">${SCRIPT}</script>
</body>
</html>`;
}

function button(action: string, label: string, primary = false): string {
  return `<button data-action="${action}"${primary ? ' class="primary"' : ''}>${escapeHtml(label)}</button>`;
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

function card(t: Translate, header: string, entry: DetailComment, now: Date): string {
  const when = formatRelativeTime(t, entry.createdAt, now);
  const author = escapeHtml(entry.author ?? 'ghost');
  return `<div class="card"><div class="card-header"><strong>${author}</strong>${header}${
    when === '' ? '' : ' · ' + escapeHtml(when)
  }</div><div class="card-body">${
    entry.bodyHtml.trim() === ''
      ? `<p class="empty">${escapeHtml(t('No description provided.'))}</p>`
      : entry.bodyHtml
  }</div></div>`;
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

const CHECK_ICONS: Record<DetailCheck['state'], string> = {
  success: '✓',
  failure: '✗',
  pending: '●',
  neutral: '–',
};

function checksSection(t: Translate, checks: DetailCheck[]): string {
  if (checks.length === 0) {
    return '';
  }
  const items = checks
    .map((check) => {
      const name = escapeHtml(check.name);
      const link = check.url ? `<a href="${escapeHtml(check.url)}">${name}</a>` : name;
      return `<li><span class="check-${check.state}">${CHECK_ICONS[check.state]}</span> ${link}</li>`;
    })
    .join('');
  return `<h2>${escapeHtml(t('Checks'))}</h2><ul class="checks">${items}</ul>`;
}

function threadsSection(t: Translate, threads: DetailThread[], now: Date): string {
  if (threads.length === 0) {
    return '';
  }
  const body = threads
    .map((thread) => {
      const location = escapeHtml(
        thread.path + (thread.line === undefined ? '' : ':' + thread.line)
      );
      const outdated = thread.isOutdated
        ? ' <span class="badge">' + escapeHtml(t('Outdated')) + '</span>'
        : '';
      return (
        `<h3><code>${location}</code>${outdated}</h3>` +
        thread.comments.map((c) => card(t, '', c, now)).join('')
      );
    })
    .join('');
  return `<h2>${escapeHtml(t('Unresolved Review Comments'))}</h2>${body}`;
}

/** 詳細パネルの HTML。GitHub の本文は GitHub が整えた HTML をそのまま入れる */
export function renderDetailHtml(
  t: Translate,
  detail: ItemDetail,
  actions: PanelActions,
  context: HtmlContext
): string {
  const isPr = detail.kind === 'pullRequest';
  const isOpen = detail.state === 'OPEN';

  const toolbar = [
    button('refresh', t('Refresh')),
    button('openInBrowser', t('Open in Browser')),
    button('copyUrl', t('Copy URL')),
  ];
  if (isPr && isOpen) {
    toolbar.push(button('checkout', t('Check Out Pull Request')));
  }
  toolbar.push(button('askAi', t('Ask AI')));
  if (actions.merge && isPr && isOpen && !detail.isDraft) {
    toolbar.push(button('merge', t('Merge...'), true));
  }
  if (actions.closeReopen && isOpen) {
    toolbar.push(button('close', isPr ? t('Close Pull Request') : t('Close Issue')));
  }
  if (actions.closeReopen && detail.state === 'CLOSED') {
    toolbar.push(button('reopen', isPr ? t('Reopen Pull Request') : t('Reopen Issue')));
  }

  const meta: string[] = [
    `<span class="badge state-${detail.state}">${escapeHtml(stateLabel(t, detail))}</span>`,
    escapeHtml(detail.repository + '#' + detail.number),
  ];
  if (detail.author) {
    meta.push(escapeHtml(t('by {0}', detail.author)));
  }
  if (isPr && detail.headRefName && detail.baseRefName) {
    meta.push(
      `<code>${escapeHtml(detail.headRefName)}</code> → <code>${escapeHtml(detail.baseRefName)}</code>`
    );
  }
  if (detail.reviewDecision) {
    meta.push(escapeHtml(reviewText(t, detail.reviewDecision)));
  }
  if (detail.mergeable === 'CONFLICTING' && isOpen) {
    meta.push(escapeHtml(t('Conflicts')));
  }
  const labels = detail.labels
    .map((label) => `<span class="badge">${escapeHtml(label)}</span>`)
    .join('');

  const canReview = actions.review && isPr && isOpen && !detail.viewerDidAuthor;
  const replyButtons = [
    ...(actions.comment ? [button('comment', t('Comment'), true)] : []),
    ...(canReview
      ? [button('approve', t('Approve')), button('requestChanges', t('Request Changes'))]
      : []),
  ];
  const reply =
    replyButtons.length === 0
      ? ''
      : `<h2>${escapeHtml(actions.comment ? t('Add a Comment') : t('Review'))}</h2>
<textarea id="body" placeholder="${escapeHtml(t('Leave a comment'))}"></textarea>
<div class="toolbar">${replyButtons.join('')}</div>`;

  const reviews = detail.reviews.length
    ? `<h2>${escapeHtml(t('Reviews'))}</h2>` +
      detail.reviews
        .map((r) => card(t, ' · ' + escapeHtml(reviewStateText(t, r.state)), r, context.now))
        .join('')
    : '';
  const comments = `<h2>${escapeHtml(t('Comments'))}</h2>${
    detail.comments.length
      ? detail.comments.map((c) => card(t, '', c, context.now)).join('')
      : `<p class="empty">${escapeHtml(t('No comments yet.'))}</p>`
  }`;

  const content = `<h1>${escapeHtml(detail.title)} <span class="meta">#${detail.number}</span></h1>
<div class="meta">${meta.join(' · ')}</div>
<div>${labels}</div>
<div class="toolbar">${toolbar.join('')}</div>
${card(t, '', { author: detail.author, createdAt: detail.createdAt, bodyHtml: detail.bodyHtml }, context.now)}
${isPr ? checksSection(t, detail.checks) : ''}
${isPr ? threadsSection(t, detail.unresolvedThreads, context.now) : ''}
${reviews}
${comments}
${reply}`;
  return page('#' + detail.number + ' ' + detail.title, content, context);
}

/** 読み込み中やエラーの時の HTML */
export function renderMessageHtml(title: string, message: string, context: HtmlContext): string {
  return page(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>`, context);
}
