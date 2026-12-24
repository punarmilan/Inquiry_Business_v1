const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const yaml = require('../../mobile/frontend/node_modules/yaml');

const repoRoot = path.resolve(__dirname, '../..');
const workflowDir = path.join(repoRoot, '.github/workflows');
const formatterPath = path.join(repoRoot, 'deploy/vps/format-verify-summary.cjs');

const expectedWorkflows = [
  'deploy.yml',
  'verify-production.yml',
  'verify-staging.yml',
  'deploy-staging.yml',
  'backup-production.yml',
  'rollback-production.yml',
];

test('all 6 GitHub Actions workflow YAMLs parse cleanly with least-privilege permissions', () => {
  for (const file of expectedWorkflows) {
    const raw = fs.readFileSync(path.join(workflowDir, file), 'utf8');
    const doc = yaml.parse(raw);
    assert.ok(doc && typeof doc === 'object', `${file} must parse to an object`);
    assert.ok(doc.name && doc.on && doc.jobs, `${file} must define name, on, and jobs`);
    assert.equal(doc.permissions?.contents, 'read', `${file} must keep contents: read`);
    assert.doesNotMatch(raw, /StrictHostKeyChecking=no/i, `${file} must never disable host key verification`);
    assert.doesNotMatch(raw, /curl\s+-[a-zA-Z]*k\b/i, `${file} must never disable TLS verification`);
  }
});

test('main auto-deploy, PR secret isolation, and shared production concurrency locks are enforced', () => {
  const deployDoc = yaml.parse(fs.readFileSync(path.join(workflowDir, 'deploy.yml'), 'utf8'));
  const qualityJob = deployDoc.jobs.quality;
  const buildJob = deployDoc.jobs['build-and-publish'];
  const stagingJob = deployDoc.jobs['deploy-staging'];
  const prodJob = deployDoc.jobs['deploy-production'];

  // PRs only run quality (no environment, no secrets)
  assert.equal(qualityJob.environment, undefined);
  assert.doesNotMatch(JSON.stringify(qualityJob), /secrets\./);
  assert.match(buildJob.if, /github\.event_name\s*!=\s*'pull_request'/);
  assert.match(stagingJob.if, /github\.event_name\s*!=\s*'pull_request'/);
  assert.match(prodJob.if, /github\.event_name\s*==\s*'push'/);
  assert.match(prodJob.if, /refs\/heads\/main/);
  assert.match(prodJob.if, /vars\.AUTO_PROD_DEPLOY_ENABLED\s*==\s*'true'/);
  assert.match(prodJob.if, /vars\.VPS_DEPLOY_ENABLED\s*==\s*'true'/);
  assert.deepEqual(prodJob.needs, ['quality', 'build-and-publish', 'deploy-staging']);

  // All mutating production workflows share one non-cancelling concurrency lock
  assert.equal(prodJob.concurrency?.group, 'ie-production-ops');
  assert.equal(prodJob.concurrency?.['cancel-in-progress'], false);
  for (const wf of ['backup-production.yml', 'rollback-production.yml']) {
    const doc = yaml.parse(fs.readFileSync(path.join(workflowDir, wf), 'utf8'));
    assert.equal(doc.concurrency?.group, 'ie-production-ops', `${wf} must share ie-production-ops lock`);
    assert.equal(doc.concurrency?.['cancel-in-progress'], false, `${wf} must not cancel in-flight prod ops`);
  }

  // Rollback requires explicit confirmation input
  const rbDoc = yaml.parse(fs.readFileSync(path.join(workflowDir, 'rollback-production.yml'), 'utf8'));
  assert.match(rbDoc.jobs['rollback-production'].if, /confirm_rollback\s*==\s*'ROLLBACK'/);

  // One-click Verify Production is read-only (never calls ie-release, ie-rollback, or backup)
  const vpRaw = fs.readFileSync(path.join(workflowDir, 'verify-production.yml'), 'utf8');
  assert.match(vpRaw, /sudo -n \/usr\/local\/sbin\/ie-verify production/);
  assert.doesNotMatch(vpRaw, /ie-release|ie-rollback|ie-db-backup-restore/);
});

test('VPS shell wrappers enforce locking, secret safety, and fail-closed guards', () => {
  const releaseSrc = fs.readFileSync(path.join(repoRoot, 'deploy/vps/release.sh'), 'utf8');
  assert.match(releaseSrc, /flock -w 90 9/);
  assert.match(releaseSrc, /OTP_DEV_RESPONSE_ENABLED/);
  assert.match(releaseSrc, /rzp_test_/);
  assert.match(releaseSrc, /legacy_inquiryexperts_project_owns_port_8088/);
  assert.match(releaseSrc, /stale_release_rejected/);
  assert.match(releaseSrc, /last-known-good/);
  assert.match(releaseSrc, /rollback_app/);
  assert.match(releaseSrc, /--remove-orphans/);
  assert.doesNotMatch(releaseSrc, /down\s+-v|--volumes/);

  const verifySrc = fs.readFileSync(path.join(repoRoot, 'deploy/vps/ie-verify.sh'), 'utf8');
  assert.match(verifySrc, /===IE_VERIFY_JSON_BEGIN===/);
  assert.match(verifySrc, /readPreference: "secondaryPreferred"/);
  assert.doesNotMatch(verifySrc, /deleteMany|insertOne|updateOne|dropDatabase|createIndex/);

  const deployRaw = fs.readFileSync(path.join(workflowDir, 'deploy.yml'), 'utf8');
  assert.match(deployRaw, /Validate VPS shell scripts & embedded Python syntax/);
  assert.match(deployRaw, /ie-rollback production previous-release/);

  const rbSrc = fs.readFileSync(path.join(repoRoot, 'deploy/vps/ie-rollback.sh'), 'utf8');
  assert.match(rbSrc, /previous-release/);
  assert.match(rbSrc, /releases_base/);
  assert.match(rbSrc, /--remove-orphans/);
  assert.doesNotMatch(rbSrc, /down\s+-v|--volumes/);

  const backupSrc = fs.readFileSync(path.join(repoRoot, 'deploy/vps/db-backup-restore.sh'), 'utf8');
  assert.match(backupSrc, /flock -w 120 9/);
  assert.match(backupSrc, /verify-archive/);
  assert.match(backupSrc, /verified_archive/);
  assert.match(backupSrc, /--network none/);
  assert.doesNotMatch(backupSrc, /mongorestore --uri/);

  const sudoSrc = fs.readFileSync(path.join(repoRoot, 'deploy/vps/setup-ci-access.sh'), 'utf8');
  assert.doesNotMatch(sudoSrc, /ALL=\(ALL\)/);
  assert.match(sudoSrc, /Defaults:iedeploy env_reset, !setenv/);
  assert.doesNotMatch(sudoSrc, /ie-db-backup-restore verify-archive production \*/);
  assert.match(sudoSrc, /visudo -cf/);
  assert.match(sudoSrc, /ie-release \^staging \[0-9a-f\]\{40\} \[0-9a-f\]\{64\}\$/);
  assert.match(releaseSrc, /approved_release "\$stage" "\$release_sha"/);
  for (const workflow of ['deploy.yml', 'deploy-staging.yml']) {
    const raw = fs.readFileSync(path.join(workflowDir, workflow), 'utf8');
    assert.doesNotMatch(raw, /scp|tar xzf/i);
    assert.match(raw, /sudo -n \/usr\/local\/sbin\/ie-release staging \$\w+ \$digest/);
  }
});

test('format-verify-summary.cjs outputs Markdown summary and exits non-zero on FAIL', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-verify-fmt-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const passRaw = path.join(tmp, 'pass.txt');
  const passJson = path.join(tmp, 'pass.json');
  const sumFile = path.join(tmp, 'summary.md');
  fs.writeFileSync(
    passRaw,
    `noise\n===IE_VERIFY_JSON_BEGIN===\n${JSON.stringify({
      stage: 'production',
      project: 'ie-production',
      expected_sha: 'a'.repeat(40),
      checked_at: '2026-12-21T12:00:00Z',
      pass_count: 1,
      warning_count: 1,
      fail_count: 0,
      overall: 'PASS',
      checks: [
        { check: 'Website HTTPS availability', status: 'PASS', mandatory: true, detail: 'HTTP 200' },
        { check: 'Recent application errors (1h)', status: 'WARNING', mandatory: false, detail: '6 lines' },
      ],
    })}\n===IE_VERIFY_JSON_END===\n`
  );
  execFileSync(process.execPath, [formatterPath, passRaw, passJson], {
    env: { ...process.env, GITHUB_STEP_SUMMARY: sumFile },
  });
  const md = fs.readFileSync(sumFile, 'utf8');
  assert.match(md, /\*\*Overall:\*\* \*\*PASS\*\*/);
  assert.match(md, /\*\*WARNING\*\*/);
  assert.equal(JSON.parse(fs.readFileSync(passJson, 'utf8')).overall, 'PASS');

  const failRaw = path.join(tmp, 'fail.txt');
  const failSumFile = path.join(tmp, 'fail-summary.md');
  fs.writeFileSync(
    failRaw,
    `===IE_VERIFY_JSON_BEGIN===\n${JSON.stringify({
      stage: 'production',
      project: 'ie-production',
      overall: 'FAIL',
      pass_count: 0,
      warning_count: 0,
      fail_count: 1,
      checks: [{ check: 'OTP provider configuration', status: 'FAIL', mandatory: true, detail: 'MISSING' }],
    })}\n===IE_VERIFY_JSON_END===\n`
  );
  // Isolate GITHUB_STEP_SUMMARY so the synthetic unit-test FAIL never pollutes CI summaries.
  assert.throws(() =>
    execFileSync(process.execPath, [formatterPath, failRaw], {
      stdio: 'pipe',
      env: { ...process.env, GITHUB_STEP_SUMMARY: failSumFile },
    })
  );
  assert.match(fs.readFileSync(failSumFile, 'utf8'), /\*\*Overall:\*\* \*\*FAIL\*\*/);
});
