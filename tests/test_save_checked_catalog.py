import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import save_checked_catalog as saving


class SaveCheckedCatalogTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.remote, self.author, self.runner = root / 'remote', root / 'author', root / 'runner'
        env = dict(GIT_AUTHOR_NAME='Test', GIT_AUTHOR_EMAIL='test@example.org',
                   GIT_COMMITTER_NAME='Test', GIT_COMMITTER_EMAIL='test@example.org')
        for key, value in env.items():
            previous = os.environ.get(key)
            if previous is None:
                self.addCleanup(os.environ.pop, key)
            else:
                self.addCleanup(os.environ.__setitem__, key, previous)
            os.environ[key] = value
        self.git(root, 'init', '-q', '--bare', '-b', 'main', str(self.remote))
        self.git(root, 'clone', '-q', self.remote.as_uri(), str(self.author))
        self.edit(self.author, {'state/current.json': 'before', 'data/catalog.json': 'before',
                                'data/removed.json': 'old', 'web/app.js': 'before'})
        self.base = self.git(self.author, 'rev-parse', 'HEAD')
        self.git(root, 'clone', '-q', '--depth=1', self.remote.as_uri(), str(self.runner))
        (self.runner / 'data/removed.json').unlink()
        self.edit(self.runner, {'state/current.json': 'validated', 'data/catalog.json': 'validated',
                                'state/objects/hash': 'new'})
        self.candidate = self.git(self.runner, 'rev-parse', 'HEAD')
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(self.runner)

    @staticmethod
    def git(repo, *args):
        return subprocess.check_output(['git', *args], cwd=repo, text=True).strip()

    def edit(self, repo, changes):
        for name, value in changes.items():
            dest = repo / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(value, encoding='utf8')
        self.git(repo, 'add', '-A')
        self.git(repo, 'commit', '-qm', 'change')
        if repo == self.author:
            self.git(repo, 'push', '-q', 'origin', 'HEAD:main')
        return self.git(repo, 'rev-parse', 'HEAD')

    def test_normal_push_and_repeated_save(self):
        self.assertEqual(saving.save(self.base, self.candidate), self.candidate)
        self.assertEqual(saving.save(self.base, self.candidate), self.candidate)
        self.assertEqual(self.git(self.remote, 'rev-parse', 'main'), self.candidate)

    def test_ui_push_preserves_both_trees_and_removals(self):
        latest = self.edit(self.author, {'README.md': 'new', 'web/message-flows.js': 'search',
                                         'tests/browser/message-flows.spec.cjs': 'test'})
        saved = saving.save(self.base, self.candidate)
        self.assertEqual(self.git(self.remote, 'rev-parse', 'main'), saved)
        self.assertEqual(self.git(self.remote, 'rev-parse', saved + '^'), latest)
        self.assertEqual(self.git(self.remote, 'show', 'main:web/message-flows.js'), 'search')
        for folder in ('state', 'data'):
            self.assertEqual(self.git(self.remote, 'rev-parse', 'main:' + folder),
                             self.git(self.runner, 'rev-parse', self.candidate + ':' + folder))
        self.assertEqual(self.git(self.runner, 'rev-parse', 'HEAD'), self.candidate)
        self.assertEqual(self.git(self.runner, 'status', '--porcelain'), '')

    def test_main_moves_after_fetch(self):
        original = saving.fetch_main

        def fetch():
            current = original()
            if mock_fetch.call_count == 1:
                self.edit(self.author, {'web/app.js': 'new UI'})
            return current

        with patch.object(saving, 'fetch_main', side_effect=fetch) as mock_fetch:
            saved = saving.save(self.base, self.candidate)
        self.assertEqual(self.git(self.remote, 'rev-parse', 'main'), saved)
        self.assertEqual(self.git(self.remote, 'show', 'main:web/app.js'), 'new UI')
        self.assertEqual(self.git(self.remote, 'show', 'main:data/catalog.json'), 'validated')

    def test_changed_inputs_require_a_fresh_check(self):
        for path in ('data/catalog.json', 'state/current.json', 'web/compare-core.js',
                     'build_site.py', 'incoming/prod/notice.docx'):
            with self.subTest(path=path):
                self.edit(self.author, {path: 'changed'})
                self.assertIsNone(saving.save(self.base, self.candidate))
                self.assertEqual(self.git(self.remote, 'show', 'main:' + path), 'changed')

    def test_check_without_data_changes_targets_current_main(self):
        latest = self.edit(self.author, {'web/app.js': 'new UI'})
        self.assertEqual(saving.save(self.base, self.base), latest)
        self.assertEqual(self.git(self.remote, 'rev-parse', 'main'), latest)

    def test_rejects_unrelated_files_in_tested_commit(self):
        self.git(self.runner, 'checkout', '-q', '--detach', self.base)
        candidate = self.edit(self.runner, {'web/app.js': 'unexpected'})
        with self.assertRaisesRegex(ValueError, 'outside state and data'):
            saving.save(self.base, candidate)
        self.assertEqual(self.git(self.remote, 'rev-parse', 'main'), self.base)

    def test_push_rejection_without_a_new_head_is_an_error(self):
        real_run = subprocess.run

        def reject(args, **kwargs):
            if args[1] == 'push':
                return subprocess.CompletedProcess(args, 1)
            return real_run(args, **kwargs)

        with patch.object(saving.subprocess, 'run', side_effect=reject):
            with self.assertRaises(subprocess.CalledProcessError):
                saving.save(self.base, self.candidate)
        self.assertEqual(self.git(self.remote, 'rev-parse', 'main'), self.base)
