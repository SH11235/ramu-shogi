import io
import json
import runpy
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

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
        self.assertEqual(last_production(fetch,lambda:None),BASE)
        self.assertFalse(module['staging_succeeded'](TARGET,fetch))

    def test_ambiguous_legacy_upload_requires_a_matching_deployment_id(self):
        step = {'name': 'Build and deploy', 'conclusion': 'failure'}
        def fetch(path):
            if path.startswith('/deployments?'):
                return [{'id': 7, 'sha': TARGET}, {'id': 1, 'sha': BASE}]
            if '/statuses?' in path:
                n = path.split('/')[2]
                state = 'error' if n == '7' else 'success'
                return [{'state': state, 'log_url': 'https://github.com/SH11235/ramu-shogi/actions/runs/' + n}]
            if '/jobs?' in path:
                return {'jobs': [{'steps': [step]}], 'total_count': 1}
            return {'event': 'workflow_dispatch', 'path': '.github/workflows/deploy-web.yml',
                    'head_sha': TARGET if path.endswith('/7') else BASE, 'display_title': 'Deploy Web'}
        with self.assertRaisesRegex(ValueError, 'deployment 7'):
            last_production(fetch, lambda: None, '1:' + TARGET)
        self.assertEqual(last_production(fetch, lambda: None, '7:' + BASE), BASE)
        self.assertEqual(last_production(fetch, lambda: TARGET), TARGET)
        step['conclusion'] = 'skipped'
        self.assertEqual(last_production(fetch, lambda: None), BASE)

    def test_public_version_response_and_legacy_spa(self):
        read = module['live_marker']
        def response(kind, data):
            def open_request(req, **kwargs):
                stream = io.BytesIO(data)
                stream.headers = Message()
                stream.headers['Content-Type'] = kind
                stream.geturl = lambda: req.full_url
                return stream
            return patch.dict(read.__globals__, {'urlopen': open_request})
        with response('application/json', json.dumps({'app': 'ramu-shogi', 'sha': TARGET}).encode()):
            self.assertEqual(read(), TARGET)
        with response('text/html', b'<script src="/assets/index.js"></script><div id="root"></div>'):
            self.assertIsNone(read())
        with response('text/html', b'<!doctype html><title>Service unavailable</title>'):
            with self.assertRaises(ValueError):
                read()
        with response('application/json', b'{"sha": "invalid"}'):
            with self.assertRaises(ValueError):
                read()

    def test_live_site_propagation_is_verified_after_upload(self):
        wait = module['wait_for_live_sha']
        observations = iter([BASE, None, TARGET])
        wait(TARGET, lambda: next(observations), lambda _: None)
        with self.assertRaisesRegex(ValueError, 'not served'):
            wait(TARGET, lambda: BASE, lambda _: None)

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
        with self.assertRaisesRegex(ValueError,'marker is missing'):
            last_production(fetch,lambda:None)
        self.assertEqual(last_production(fetch,lambda:TARGET), TARGET)


if __name__ == '__main__':
    unittest.main()
