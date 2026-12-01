import runpy
import unittest
from pathlib import Path

module = runpy.run_path(str(Path(__file__).with_name('verify-web-release.py')))
verify = module['verify']
last_production = module['last_production']
BASE, TARGET, TIP = ('a' * 40, 'b' * 40, 'c' * 40)
REQUEST = 'd' * 32


class ReleaseVerification(unittest.TestCase):
    def test_only_staged_forward_main_ranges_are_accepted(self):
        def git(*args):
            return '\n'.join((TIP, TARGET, BASE))
        verify(TIP, BASE, REQUEST, TIP, BASE, git, lambda _: True)
        with self.assertRaises(ValueError):
            verify(TARGET, BASE, REQUEST, TIP, BASE, git, lambda _: False)
        for candidate, base, live in (('f' * 40, BASE, BASE), (TARGET, TIP, TIP), (TARGET, BASE, TIP)):
            with self.assertRaises(ValueError):
                verify(candidate, base, REQUEST, TIP, live, git, lambda _: True)

    def test_preview_deployments_do_not_count_as_web_releases(self):
        def fetch(path):
            if path.startswith('/deployments?'):
                return [{'id': 4, 'sha': TARGET}] + ([{'id': 1, 'sha': BASE}] if 'production' in path else [])
            if path.startswith('/deployments/'):
                run = '1' if '/1/' in path else '4'
                return [{'state':'success','log_url':'https://github.com/SH11235/ramu-shogi/actions/runs/' + run}]
            if path.endswith('/4'):
                return {'path':'.github/workflows/pulumi-preview.yml'}
            return {'event':'workflow_dispatch','path':'.github/workflows/deploy-web.yml',
                    'head_sha':BASE,'display_title':'Deploy Web'}
        self.assertEqual(last_production(fetch),BASE)
        self.assertFalse(module['staging_succeeded'](TARGET,fetch))

    def test_skips_in_progress_and_resolves_pinned_release(self):
        def fetch(path):
            if path.startswith('/deployments?'):
                return [{'id': 2}, {'id': 1, 'sha': TIP}]
            if path.startswith('/deployments/2/'):
                return [{'state': 'in_progress'}]
            if path.startswith('/deployments/1/'):
                return [{'state': 'success', 'log_url': 'https://github.com/SH11235/ramu-shogi/actions/runs/1/job/2'}]
            return {'event': 'workflow_dispatch', 'head_sha': TIP, 'path': '.github/workflows/deploy-web.yml',
                    'display_title': 'Production ' + TARGET + ' / ' + REQUEST}
        self.assertEqual(last_production(fetch), TARGET)


if __name__ == '__main__':
    unittest.main()
