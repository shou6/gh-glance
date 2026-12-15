/**
 * `npm run check:deps` の手順と結果の要約を組み立てる（scripts/check-deps.js が使う）。
 * dependabot の更新を取り込んだ後に、依存関係が壊れていないかを一度に確かめる。
 * 実際にコマンドを動かすのはスクリプト側で、ここは何をどの順で動かすかと、結果の読み方だけを決める。
 */

export interface CheckStep {
  /** 実行中と要約に表示する見出し */
  title: string;
  command: string;
  args: string[];
  /** 0 以外で終わっても失敗にしない。結果を見せるだけの手順に使う */
  informational?: boolean;
}

export interface StepResult {
  step: CheckStep;
  /** 終了コード。起動できなかった時は null */
  status: number | null;
}

export interface CheckSummary {
  /** 手順ごとに 1 行 */
  lines: string[];
  exitCode: number;
}

/**
 * 依存関係を確かめる手順。途中で失敗しても最後まで動かす前提で並べる。
 * npm ci は使わない（F5 の watch が esbuild.exe を掴んでいると node_modules の削除に失敗して壊れる）。
 */
export function buildCheckSteps(): CheckStep[] {
  return [
    { title: '依存を入れる', command: 'npm', args: ['install'] },
    { title: '型検査・lint・ビルド', command: 'npm', args: ['run', 'compile'] },
    // pretest で単体テストも動き、その後に VS Code 上の統合テストが動く
    { title: '単体テストと統合テスト', command: 'npm', args: ['test'] },
    // 開発用の依存にだけ残る脆弱性で毎回失敗しないよう、件数を見せるだけにする
    { title: '脆弱性', command: 'npm', args: ['audit'], informational: true },
    // 新版があると終了コード 1 になるが、壊れているわけではない
    { title: '新しい版', command: 'npm', args: ['outdated'], informational: true },
  ];
}

/** 各手順の成否を 1 行ずつにまとめ、失敗の扱いになる手順が 1 つでも失敗していれば終了コード 1 にする */
export function summarizeCheck(results: StepResult[]): CheckSummary {
  let exitCode = 0;
  const lines = results.map(({ step, status }) => {
    const commandLine = [step.command, ...step.args].join(' ');
    if (status === 0) {
      return 'OK     ' + step.title + ' (' + commandLine + ')';
    }
    const code = status === null ? '起動できず' : '終了コード ' + status;
    if (step.informational) {
      return '要確認 ' + step.title + ' (' + commandLine + ', ' + code + ')';
    }
    exitCode = 1;
    return 'NG     ' + step.title + ' (' + commandLine + ', ' + code + ')';
  });
  return { lines, exitCode };
}
