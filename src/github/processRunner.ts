import { execFile } from 'child_process';
import type { CommandRunner } from './ghClient';

/**
 * child_process.execFile で外部コマンドを動かす。シェルを通さないので、引数の中の記号が解釈されない。
 * gh.exe は .cmd ではないため、Windows でもそのまま起動できる
 */
export const execFileRunner: CommandRunner = (file, args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      {
        maxBuffer: 32 * 1024 * 1024,
        timeout: 60_000,
        windowsHide: true,
        // 対話の確認や色付けを止め、出力をそのまま読めるようにする
        env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      },
      (error, stdout, stderr) => {
        if (error && typeof error.code === 'string') {
          // ENOENT など、起動そのものの失敗
          reject(error);
          return;
        }
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        resolve({ stdout, stderr, code });
      }
    );
    if (input !== undefined) {
      // 読み終える前に相手が終わっても、結果は上の終了コードで分かる
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(input);
    }
  });
