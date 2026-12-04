#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把生产运行时文件恢复到回滚点，保留 CI / 测试 / 文档 / 工具。

06-008：旧 rollback.yml 用 `git read-tree -u --reset TARGET` 整树覆盖，
会把回滚点之后别人合入的 workflow、测试和文档一起抹掉。这里只回滚
页面、脚本、样式、题库、字体、vendor、图标等运行时会读的文件；
`.github/`、`test/`、`tools/`、`docs/`、`AGENTS.md` 保持当前版本。

用法：
  python3 tools/rollback_runtime.py <target-sha>          # 只打印将回滚的提交/文件
  python3 tools/rollback_runtime.py <target-sha> --apply  # 实际恢复
"""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# 运行时目录：页面/脚本/素材；不含 workflow、测试、工具、文档。
RUNTIME_DIRS = ('data', 'fonts', 'vendor', 'images', 'icons', 'og')
RUNTIME_ROOTS = {
    '.nojekyll', 'manifest.webmanifest', 'version.json', 'netlify.toml', 'vercel.json',
    'sw.js', 'offline-manifest.json', 'questions.json',
}
# 根目录只收页面/样式/脚本；这些是仓库/构建工具，不属于生产运行时。
TOOL_ROOT = {
    'package.json', 'package-lock.json', 'match_eval.mjs', 'verify_site.mjs',
    'build_offline_manifest.py', 'bump_assets.py', 'safe_push.sh', 'sync-both.sh',
    'questions.js',  # 旧题库快照，页面读 data/*.js
}


def is_runtime(path):
    parts = path.split('/')
    if parts[0] in ('data', 'fonts', 'vendor', 'images', 'icons', 'og'):
        return True
    if len(parts) != 1:
        return False
    if path in RUNTIME_ROOTS:
        return True
    if path in TOOL_ROOT:
        return False
    return path.endswith(('.html', '.css', '.js'))


def git(*args, **kwargs):
    return subprocess.run(['git'] + list(args), cwd=ROOT, check=kwargs.pop('check', True),
                          text=True, capture_output=True, **kwargs)


def tree_files(ref):
    out = git('ls-tree', '-r', '--name-only', ref).stdout
    return [line for line in out.splitlines() if line]


def main():
    if len(sys.argv) < 2:
        print('用法: python3 tools/rollback_runtime.py <target-sha> [--apply]', file=sys.stderr)
        return 2
    target = sys.argv[1]
    apply = '--apply' in sys.argv
    head = git('rev-parse', 'HEAD').stdout.strip()
    git('cat-file', '-e', target + '^{commit}')
    if target == head:
        print('目标就是当前 HEAD，无需回滚')
        return 0
    commits = git('log', '--oneline', '--reverse', target + '..HEAD').stdout.strip().splitlines()
    print('将回滚以下 %d 个提交：' % len(commits))
    for c in commits:
        print('  ' + c)
    current = {p for p in tree_files('HEAD') if is_runtime(p)}
    target_runtime = {p for p in tree_files(target) if is_runtime(p)}
    changed = sorted(current | target_runtime)
    print('\n运行时文件 %d 个：' % len(changed))
    for p in changed:
        if p in target_runtime:
            print('  恢复 ' + p)
        else:
            print('  删除 ' + p)
    if not apply:
        print('\n预览完成；加 --apply 才会改工作区。')
        return 0
    for p in changed:
        if p in target_runtime:
            git('checkout', target, '--', p)
        else:
            git('rm', '-f', '--ignore-unmatch', p, check=False)
    # 清单与版本号必须基于恢复后的运行时重算，不能沿用回滚点之前/之后的旧令牌。
    subprocess.run([sys.executable, os.path.join(ROOT, 'build_offline_manifest.py')], cwd=ROOT, check=True)
    subprocess.run([sys.executable, os.path.join(ROOT, 'bump_assets.py')], cwd=ROOT, check=True)
    print('\n运行时已恢复到 %s；CI/测试/工具/文档未动。' % target[:12])
    return 0


if __name__ == '__main__':
    sys.exit(main())
