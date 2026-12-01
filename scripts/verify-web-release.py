"""Verify the reviewed commit against the production site and its staging deployment."""
import json
import os
import re
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

REPO = 'SH11235/ramu-shogi'
API = f'https://api.github.com/repos/{REPO}'
SHA = re.compile(r'[0-9a-f]{40}')
REQUEST = re.compile(r'[0-9a-f]{32}')


def get(path):
    req = Request(API + path, headers={'Authorization': 'Bearer ' + os.environ['GH_TOKEN'],
                                       'Accept': 'application/vnd.github+json'})
    with urlopen(req, timeout=20) as response:
        return json.load(response)


def deployment_workflow(row, status, fetch):
    match = re.fullmatch(r'https://github\.com/SH11235/ramu-shogi/actions/runs/(\d+)(?:/job/\d+)?',
                         status.get('log_url', ''), re.I)
    if not match:
        raise ValueError('Unknown deployment source')
    workflow = fetch('/actions/runs/' + match[1])
    if workflow['path'] == '.github/workflows/pulumi-preview.yml':
        return None
    if workflow['path'] != '.github/workflows/deploy-web.yml':
        raise ValueError('Unexpected deployment workflow')
    if workflow.get('head_sha') != row['sha']:
        raise ValueError('Deployment and workflow commits differ')
    return dict(workflow, id=match[1])


def live_marker():
    source = 'https://ramu-shogi.sh11235.com/ramu-release.json'
    req = Request(source + '?at=' + str(time.time_ns()), headers={'Cache-Control':'no-cache',
                                                                 'User-Agent':'ramu-release-check/1'})
    try:
        with urlopen(req, timeout=20) as response:
            if not response.geturl().startswith(source + '?'):
                raise ValueError('Production version URL redirected')
            kind = response.headers.get_content_type()
            data = response.read(32768)
            if kind == 'text/html' and b'<div id="root"></div>' in data and b'/assets/' in data:
                return None
            if kind != 'application/json':
                raise ValueError('Unexpected production version response')
            marker = json.loads(data)
    except HTTPError as exc:
        if exc.code == 404:
            return None
        raise
    if not isinstance(marker, dict):
        raise ValueError('Invalid production version marker')
    sha = marker.get('sha')
    if marker.get('app') != 'ramu-shogi' or not isinstance(sha,str) or not re.fullmatch(r'[0-9a-f]{40}',sha):
        raise ValueError('Invalid production version marker')
    return sha


def may_have_published(run_id, fetch):
    page = fetch(f'/actions/runs/{run_id}/jobs?filter=all&per_page=100')
    jobs = page['jobs']
    if not jobs or len(jobs) != page['total_count']:
        return True
    for job in jobs:
        build = next((s for s in job.get('steps', []) if s['name'] == 'Build and deploy'), None)
        if build is None or build.get('conclusion') != 'skipped':
            return True
    return False


def legacy_version(row, override):
    match = re.fullmatch(r'([0-9]+):([a-f0-9]{40})', override or '')
    if match and match[1] == str(row['id']):
        return match[2]
    raise ValueError(f'Production version marker is missing. Verify live assets for deployment {row["id"]} '
                     'before setting RAMU_LEGACY_PRODUCTION_VERSION to <deployment-id>:<verified-sha>.')


def last_production(fetch=get, marker=live_marker, legacy_override=''):
    live = marker()
    if live:
        return live
    for page in range(1, 11):
        rows = fetch(f'/deployments?environment=production&per_page=20&page={page}')
        for dep in rows:
            states = fetch(f'/deployments/{dep["id"]}/statuses?per_page=100')
            for status in states:
                if status['state'] not in ('success', 'failure', 'error'):
                    continue
                workflow = deployment_workflow(dep, status, fetch)
                if not workflow:
                    continue
                if workflow['event'] != 'workflow_dispatch':
                    raise ValueError('Unexpected production event')
                if status['state'] != 'success':
                    if may_have_published(workflow['id'], fetch):
                        return legacy_version(dep, legacy_override)
                    continue
                if workflow['display_title'] == 'Deploy Web' and SHA.fullmatch(dep['sha']):
                    return dep['sha']
                return legacy_version(dep, legacy_override)
        if len(rows) < 20:
            break
    raise ValueError('No verified production deployment in history')


def staging_succeeded(sha, fetch=get):
    rows = fetch(f'/deployments?environment=staging&sha={sha}&per_page=100')
    for row in rows:
        if row.get('sha') != sha:
            continue
        for status in fetch(f'/deployments/{row["id"]}/statuses?per_page=100'):
            if status['state'] == 'success':
                workflow = deployment_workflow(row, status, fetch)
                if workflow and workflow['event'] in ('push','workflow_dispatch') and workflow.get('head_branch') == 'main':
                    return True
    return False


def wait_for_live_sha(expected, marker=live_marker, delay=time.sleep):
    for attempt in range(7):
        try:
            if marker() == expected:
                return
        except (URLError, TimeoutError):
            if attempt == 6:
                raise
        if attempt < 6:
            delay(10)
    raise ValueError('The production site has not served the reviewed commit')


def verify(candidate, base, request_id, head, live, git, staged):
    if not all(isinstance(s, str) and SHA.fullmatch(s) for s in (candidate, base, head, live)) or not REQUEST.fullmatch(request_id):
        raise ValueError('Production requires a reviewed commit, production base and request ID')
    if base != live:
        raise ValueError('Production has changed since review')
    history = git('rev-list', '--first-parent', head).splitlines()
    if candidate not in history or base not in history or history.index(candidate) >= history.index(base):
        raise ValueError('The approved range must advance along the main first-parent history')
    if not staged(candidate):
        raise ValueError('The exact production candidate has no successful staging deployment')


if __name__ == '__main__':
    def git(*args):
        return subprocess.check_output(['git', *args], text=True).strip()

    import sys
    if sys.argv[1:] == ['--check-live']:
        wait_for_live_sha(os.environ['CANDIDATE'])
        sys.exit(0)
    verify(os.environ['CANDIDATE'], os.environ['BASE'], os.environ['RELEASE_REQUEST'],
           os.environ['GITHUB_SHA'], last_production(legacy_override=os.environ.get('RAMU_LEGACY_PRODUCTION_VERSION','')), git, staging_succeeded)
