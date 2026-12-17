/** 差分のどちら側か。GitHub の DiffSide。LEFT は変更前、RIGHT は変更後 */
export type DiffSide = 'LEFT' | 'RIGHT';

/** 差分の 1 行。削除した行は変更前の、追加した行は変更後の行番号だけを持つ */
export interface DiffLine {
  kind: 'context' | 'add' | 'del';
  /** 行頭の +、-、空白を除いた本文 */
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  /** @@ -1,2 +1,3 @@ の行 */
  header: string;
  lines: DiffLine[];
}

/** 変更されたファイル 1 つ */
export interface DiffFile {
  /** 変更後のパス。削除したファイルは変更前のパス */
  path: string;
  /** 名前を変えた時の、変更前のパス */
  oldPath?: string;
  status: 'added' | 'deleted' | 'renamed' | 'modified';
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** git が引用符で囲んだパスを戻す。日本語などは UTF-8 のバイトが 8 進数で書かれている */
function unquote(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"')) {
    return path;
  }
  const bytes: number[] = [];
  const body = path.slice(1, -1);
  const escapes: Record<string, number> = { n: 10, t: 9, '"': 34, '\\': 92 };
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'));
      continue;
    }
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else {
      const next = body[i + 1] ?? '';
      bytes.push(escapes[next] ?? next.charCodeAt(0));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** --- a/x や +++ b/x の行のパス。/dev/null は undefined */
function markerPath(line: string): string | undefined {
  const raw = unquote(line.slice(4).replace(/\t.*$/, ''));
  if (raw === '/dev/null') {
    return undefined;
  }
  return raw.replace(/^[ab]\//, '');
}

/** diff --git a/x b/y の行から、変更後のパスを取る。--- や +++ が無いファイル（バイナリなど）に使う */
function gitHeaderPath(line: string): string {
  const rest = line.slice('diff --git '.length);
  const quoted = /"b\/(?:[^"\\]|\\.)*"$/.exec(rest);
  if (quoted) {
    return unquote('"' + quoted[0].slice(3));
  }
  const index = rest.lastIndexOf(' b/');
  return index >= 0 ? rest.slice(index + 3) : rest;
}

/**
 * ハンクの行を読み、次に読む行の位置を返す。
 * 見出しの行数だけ読むので、空白だけの行が削られた差分でも次のファイルまで読み進めない。
 * 行数の無い diffHunk（レビューのコメントのもの）は、読める所まで読む
 */
function readHunk(lines: string[], start: number, hunk: DiffHunk, limited = true): number {
  const match = HUNK_HEADER.exec(hunk.header);
  let oldLine = match ? Number(match[1]) : 0;
  let newLine = match ? Number(match[3]) : 0;
  let oldLeft = limited && match ? Number(match[2] ?? '1') : Infinity;
  let newLeft = limited && match ? Number(match[4] ?? '1') : Infinity;
  let i = start;
  for (; i < lines.length && (oldLeft > 0 || newLeft > 0); i++) {
    const line = lines[i];
    const mark = line.charAt(0);
    if (mark === ' ' || (line === '' && limited)) {
      hunk.lines.push({ kind: 'context', text: line.slice(1), oldLine, newLine });
      oldLine++;
      newLine++;
      oldLeft--;
      newLeft--;
    } else if (mark === '-') {
      hunk.lines.push({ kind: 'del', text: line.slice(1), oldLine });
      oldLine++;
      oldLeft--;
    } else if (mark === '+') {
      hunk.lines.push({ kind: 'add', text: line.slice(1), newLine });
      newLine++;
      newLeft--;
    } else if (mark !== '\\') {
      break;
    }
  }
  // 最後の行の後の「\ No newline at end of file」を読み飛ばす
  while (i < lines.length && lines[i].startsWith('\\')) {
    i++;
  }
  return i;
}

/** gh pr diff の出力（unified diff）を、ファイルごとに読む */
export function parseUnifiedDiff(text: string): DiffFile[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('diff --git ')) {
      file = {
        path: gitHeaderPath(line),
        status: 'modified',
        binary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
      };
      files.push(file);
      i++;
      continue;
    }
    if (!file) {
      i++;
      continue;
    }
    if (line.startsWith('@@')) {
      const hunk: DiffHunk = { header: line, lines: [] };
      i = readHunk(lines, i + 1, hunk);
      file.hunks.push(hunk);
      file.additions += hunk.lines.filter((l) => l.kind === 'add').length;
      file.deletions += hunk.lines.filter((l) => l.kind === 'del').length;
      continue;
    }
    if (line.startsWith('new file mode')) {
      file.status = 'added';
    } else if (line.startsWith('deleted file mode')) {
      file.status = 'deleted';
    } else if (line.startsWith('rename from ')) {
      file.status = 'renamed';
      file.oldPath = unquote(line.slice('rename from '.length));
    } else if (line.startsWith('rename to ')) {
      file.path = unquote(line.slice('rename to '.length));
    } else if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      file.binary = true;
    } else if (line.startsWith('--- ')) {
      const path = markerPath(line);
      if (path !== undefined && file.status === 'deleted') {
        file.path = path;
      }
    } else if (line.startsWith('+++ ')) {
      const path = markerPath(line);
      if (path !== undefined) {
        file.path = path;
      }
    }
    i++;
  }
  return files;
}

/** レビューのコメントの diffHunk（ハンク 1 つ）を読む。読めない時は空 */
export function parseDiffHunk(diffHunk: string): DiffLine[] {
  const lines = diffHunk.replace(/\r\n/g, '\n').split('\n');
  if (!HUNK_HEADER.test(lines[0] ?? '')) {
    return [];
  }
  const hunk: DiffHunk = { header: lines[0], lines: [] };
  // diffHunk はコメントした行で切れていて、見出しの行数とは合わない
  readHunk(lines, 1, hunk, false);
  return hunk.lines;
}

/** 行にコメントする時の、左右と行番号 */
export function commentTarget(line: DiffLine): { side: DiffSide; line: number } {
  return line.kind === 'del'
    ? { side: 'LEFT', line: line.oldLine ?? 0 }
    : { side: 'RIGHT', line: line.newLine ?? 0 };
}

/** 差分の中の、その側の行番号の行。差分に無い行（ハンクの外）は undefined */
export function findDiffLine(file: DiffFile, side: DiffSide, line: number): DiffLine | undefined {
  for (const hunk of file.hunks) {
    for (const candidate of hunk.lines) {
      const number = side === 'LEFT' ? candidate.oldLine : candidate.newLine;
      if (
        number === line &&
        (side === 'LEFT' ? candidate.kind !== 'add' : candidate.kind !== 'del')
      ) {
        return candidate;
      }
    }
  }
  return undefined;
}
