"""Save a tested Check SFR candidate without overwriting a concurrent main push."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile


def git(*args, env=None):
    return subprocess.check_output(['git', *args], env=env).strip().decode('ascii')


def fetch_main():
    subprocess.run(['git', 'fetch', '--no-tags', 'origin', 'refs/heads/main'], check=True)
    return git('rev-parse', 'FETCH_HEAD')


def changed_paths(base, current):
    changes = subprocess.check_output(
        ['git', 'diff', '--name-only', '-z', '--no-renames', base, current, '--'])
    return changes.split(b'\0')[:-1]


def compatible(base, current):
    """Only allow independent edits. The journal generator imports compare-core.js."""
    if subprocess.run(['git', 'merge-base', '--is-ancestor', base, current]).returncode != 0:
        return False
    for path in changed_paths(base, current):
        if path == b'README.md' or path.startswith((b'docs/', b'tests/')):
            continue
        if path.startswith(b'web/') and path != b'web/compare-core.js':
            continue
        return False
    return True


def transplant(current, candidate):
    """Build a child of current using the tested data trees and an isolated index."""
    with tempfile.TemporaryDirectory() as directory:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(directory) / 'index'))
        git('read-tree', current, env=env)
        git('restore', '--staged', '--source', candidate, '--', 'state', 'data', env=env)
        tree = git('write-tree', env=env)
    if tree == git('rev-parse', current + '^{tree}'):
        return current
    return git('commit-tree', tree, '-p', current, '-m', 'Update SFR specifications and check status')


def save(base, candidate, attempts=3):
    """Return the saved SHA, or None when a fresh check of main is required."""
    if candidate != base:
        if git('rev-list', '--parents', '-n', '1', candidate).split() != [candidate, base]:
            raise ValueError('Expected a single check commit on the tested base')
        changes = changed_paths(base, candidate)
        if not changes or not all(path.startswith((b'state/', b'data/')) for path in changes):
            raise ValueError('Check commit contains changes outside state and data')
    current = fetch_main()
    for _ in range(attempts):
        if current == candidate:
            return current
        if current == base:
            selected = candidate
        elif compatible(base, current):
            selected = transplant(current, candidate)
        else:
            return None
        if selected == current:
            return current
        push = subprocess.run(['git', 'push', 'origin', selected + ':refs/heads/main'])
        if push.returncode == 0:
            return selected
        latest = fetch_main()
        if latest == selected:
            return selected
        if latest == current:
            push.check_returncode()
        current = latest
    return None


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base')
    args = parser.parse_args()
    saved = save(args.base, git('rev-parse', 'HEAD'))
    print(saved or '')
