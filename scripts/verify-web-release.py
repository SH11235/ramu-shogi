"""Resolve the last successful production deployment and check a reviewed commit."""
import json
import os
import re
import subprocess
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


def deployment_workflow(row, fetch):
    states = fetch(f'/deployments/{row["id"]}/statuses?per_page=100')
    success = next((s for s in states if s['state'] == 'success'), None)
    if not success:
        return None
    match = re.fullmatch(r'https://github\.com/SH11235/ramu-shogi/actions/runs/(\d+)(?:/job/\d+)?',
                         success.get('log_url', ''), re.I)
    if not match:
        raise ValueError('Unknown deployment source')
    workflow = fetch('/actions/runs/' + match[1])
    if workflow['path'] == '.github/workflows/pulumi-preview.yml':
        return None
    if workflow['path'] != '.github/workflows/deploy-web.yml':
        raise ValueError('Unexpected deployment workflow')
    if workflow.get('head_sha') != row['sha']:
        raise ValueError('Deployment and workflow commits differ')
    return workflow


def last_production(fetch=get):
    for page in range(1, 11):
        rows = fetch(f'/deployments?environment=production&per_page=20&page={page}')
        for dep in rows:
            workflow = deployment_workflow(dep, fetch)
            if not workflow:
                continue
            if workflow['event'] != 'workflow_dispatch':
                raise ValueError('Unexpected production event')
            title = workflow['display_title']
            if title == 'Deploy Web':
                sha = dep['sha']
            else:
                label = re.fullmatch(r'Production ([0-9a-f]{40}) / ([0-9a-f]{32})', title)
                if not label:
                    raise ValueError('Unrecognized production workflow title')
                sha = label[1]
            if not re.fullmatch(r'[0-9a-f]{40}', sha):
                raise ValueError('Invalid production deployment SHA')
            return sha
        if len(rows) < 20:
            break
    raise ValueError('No verified production deployment in history')


def staging_succeeded(sha, fetch=get):
    rows = fetch(f'/deployments?environment=staging&sha={sha}&per_page=100')
    for row in rows:
        if row.get('sha') != sha:
            continue
        workflow = deployment_workflow(row, fetch)
        if workflow and workflow['event'] in ('push','workflow_dispatch') and workflow.get('head_branch') == 'main':
            return True
    return False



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

    verify(os.environ['CANDIDATE'], os.environ['BASE'], os.environ['RELEASE_REQUEST'],
           os.environ['GITHUB_SHA'], last_production(), git, staging_succeeded)
