import * as assert from 'assert';
import { matchFolders, parseGitRemotes, repoFromItemUrl } from '../../git/remotes';

suite('parseGitRemotes', () => {
  test('https、scp 形式、ssh:// の URL からホストと owner/name を読む', () => {
    const stdout = [
      'origin\thttps://github.com/Acme/Web.git (fetch)',
      'origin\thttps://github.com/Acme/Web.git (push)',
      'work\tgit@ghe.example.com:team/api.git (fetch)',
      'mirror\tssh://git@github.com:22/acme/tools (fetch)',
      'local\t/srv/git/repo.git (fetch)',
      '',
    ].join('\n');
    assert.deepStrictEqual(parseGitRemotes(stdout), [
      { host: 'github.com', nameWithOwner: 'acme/web' },
      { host: 'ghe.example.com', nameWithOwner: 'team/api' },
      { host: 'github.com', nameWithOwner: 'acme/tools' },
    ]);
  });

  test('https の URL に含まれる認証情報は無視する', () => {
    assert.deepStrictEqual(parseGitRemotes('origin\thttps://user:tok@github.com/a/b (fetch)'), [
      { host: 'github.com', nameWithOwner: 'a/b' },
    ]);
  });
});

suite('repoFromItemUrl', () => {
  test('Issue と PR の URL からホストと owner/name を読む', () => {
    assert.deepStrictEqual(repoFromItemUrl('https://github.com/acme/web/pull/12'), {
      host: 'github.com',
      nameWithOwner: 'acme/web',
    });
    assert.deepStrictEqual(repoFromItemUrl('https://GHE.example.com/team/api/issues/3'), {
      host: 'ghe.example.com',
      nameWithOwner: 'team/api',
    });
    assert.strictEqual(repoFromItemUrl('https://github.com/acme'), undefined);
  });
});

suite('matchFolders', () => {
  test('ホストと owner/name が一致するフォルダーだけを返す。大文字小文字は区別しない', () => {
    const folders = [
      { folder: 'a', remotes: [{ host: 'github.com', nameWithOwner: 'acme/web' }] },
      { folder: 'b', remotes: [{ host: 'ghe.example.com', nameWithOwner: 'acme/web' }] },
      { folder: 'c', remotes: [] },
    ];
    assert.deepStrictEqual(
      matchFolders(folders, { host: 'github.com', nameWithOwner: 'Acme/Web' }),
      ['a']
    );
  });
});
