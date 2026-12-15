import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

// out/test/integration から見たプロジェクトルート
const ROOT = path.resolve(__dirname, '../../..');

interface Manifest {
  name: string;
  publisher: string;
}

function extensionId(): string {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as Manifest;
  return manifest.publisher + '.' + manifest.name;
}

// 宣言だけの拡張機能は実行時のコードを持たない。contributes の効き目（設定の既定値など）を
// VS Code の API で確かめるテストを、ここに足していく
suite('Extension', () => {
  test('拡張機能が読み込まれている', () => {
    assert.ok(vscode.extensions.getExtension(extensionId()), '見つからない: ' + extensionId());
  });
});
