const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '../../..');

for (const [label, relativePath] of [
  ['mobile backend env.js', 'mobile/backend/src/config/env.js'],
  ['website backend env.js', 'website/backend/src/config/env.js'],
]) {
  test(`${label} loads .env.local before .env without override`, () => {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    const localIdx = source.indexOf('../../.env.local');
    const envIdx = source.indexOf("'../../.env'");
    assert.ok(localIdx > 0, 'expected .env.local dotenv load');
    assert.ok(envIdx > localIdx, 'expected .env.local to load before .env');
    assert.ok(!/override\s*:\s*true/.test(source), 'dotenv must not override process.env');
  });
}

test('process.env overrides .env.local and .env.local overrides .env', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-precedence-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(tempDir, '.env'),
    'FROM_ENV=base\nLOCAL_WINS=from-env\nPROCESS_WINS=from-env\n'
  );
  fs.writeFileSync(
    path.join(tempDir, '.env.local'),
    'LOCAL_WINS=from-env-local\nPROCESS_WINS=from-env-local\n'
  );

  const probe = `
    const dotenv = require(${JSON.stringify(require.resolve('dotenv'))});
    const path = require('path');
    dotenv.config({ path: path.join(${JSON.stringify(tempDir)}, '.env.local') });
    dotenv.config({ path: path.join(${JSON.stringify(tempDir)}, '.env') });
    console.log(JSON.stringify({
      FROM_ENV: process.env.FROM_ENV,
      LOCAL_WINS: process.env.LOCAL_WINS,
      PROCESS_WINS: process.env.PROCESS_WINS,
    }));
  `;

  const output = execFileSync(process.execPath, ['-e', probe], {
    encoding: 'utf8',
    env: { ...process.env, PROCESS_WINS: 'from-process-env' },
  });

  assert.deepEqual(JSON.parse(output.trim()), {
    FROM_ENV: 'base',
    LOCAL_WINS: 'from-env-local',
    PROCESS_WINS: 'from-process-env',
  });
});
