// Checks, before anything is built, that the commit a release builds is in the history of main and that the
// latest push run of CI (ci.yml) on main for it succeeded. Fails closed; a dry run reports what
// is missing and goes on. Node built-ins and fetch only: it runs before `npm ci`.
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, HEAD_SHA, DRY_RUN ('true' for a rehearsal).
import { appendFileSync } from 'node:fs';

const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, HEAD_SHA: sha, DRY_RUN: dryRun, GITHUB_OUTPUT: output } = process.env;
if (!token || !repo || !sha) throw new Error('GITHUB_TOKEN, GITHUB_REPOSITORY and HEAD_SHA are required');

const api = async (path: string): Promise<unknown> => {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}`);
  return response.json();
};

const problems: string[] = [];
// The tip of main is resolved first, so that a tag named `main` cannot stand in for the branch.
// compare/{tip}...{sha}: `identical` (sha is the tip) or `behind` with ahead_by 0 (sha is in the
// history of main) is accepted, as in astro-gram's release gate; `ahead` or `diverged` is not.
const tip = ((await api('branches/main')) as { commit: { sha: string } }).commit.sha;
const compare = (await api(`compare/${tip}...${sha}`)) as { status: string; ahead_by: number };
if (!((compare.status === 'identical' || compare.status === 'behind') && compare.ahead_by === 0)) problems.push(`${sha} is not in the history of main (compare status ${compare.status})`);
const runs = (await api(`actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=100`)) as {
  workflow_runs: { run_number: number; run_attempt: number; status: string; conclusion: string | null; html_url: string }[];
};
const latest = [...runs.workflow_runs].sort((a, b) => b.run_number - a.run_number || b.run_attempt - a.run_attempt)[0];
if (!latest) problems.push(`no push run of ci.yml on main for ${sha}`);
else if (latest.status !== 'completed' || latest.conclusion !== 'success') problems.push(`the latest CI run for ${sha} is ${latest.status}/${latest.conclusion}: ${latest.html_url}`);

if (problems.length === 0) {
  console.log(`gate evidence: ${sha} is on main and CI passed (${latest?.html_url})`);
  if (output) appendFileSync(output, 'gate-evidence=pass\n');
} else {
  for (const p of problems) console.log(`::${dryRun === 'true' ? 'warning' : 'error'}::${p}`);
  if (output) appendFileSync(output, 'gate-evidence=fail\n');
  if (dryRun !== 'true') process.exit(1);
}
