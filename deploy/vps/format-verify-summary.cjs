#!/usr/bin/env node
// Formats ie-verify JSON output into a GitHub Actions Job Summary Markdown table
// and exits non-zero if any mandatory check failed. Never prints secret values.
const fs = require('node:fs');

const inputPath = process.argv[2];
const outJsonPath = process.argv[3] || '';
if (!inputPath) {
  console.error('Usage: node format-verify-summary.cjs <raw-output-file> [report-json-out]');
  process.exit(64);
}

const raw = fs.readFileSync(inputPath, 'utf8');
const begin = '===IE_VERIFY_JSON_BEGIN===';
const end = '===IE_VERIFY_JSON_END===';
const i = raw.indexOf(begin);
const j = raw.indexOf(end);
if (i === -1 || j === -1 || j <= i) {
  console.error('Missing IE_VERIFY JSON markers in verification output.');
  process.exit(1);
}

const report = JSON.parse(raw.slice(i + begin.length, j).trim());
if (outJsonPath) {
  fs.writeFileSync(outJsonPath, JSON.stringify(report, null, 2) + '\n');
}

const lines = [
  `## Verification Report (${String(report.stage || 'unknown').toUpperCase()})`,
  '',
  `- **Overall:** **${report.overall}**`,
  `- **Project:** \`${report.project || 'unknown'}\``,
  `- **Expected SHA:** \`${report.expected_sha || 'not specified'}\``,
  `- **Checked At (UTC):** \`${report.checked_at || 'unknown'}\``,
  `- **Counts:** PASS=${report.pass_count ?? 0} | WARNING=${report.warning_count ?? 0} | FAIL=${report.fail_count ?? 0}`,
  '',
  '| Check | Status | Mandatory | Detail |',
  '| --- | --- | --- | --- |',
];

for (const c of report.checks || []) {
  const detail = String(c.detail || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  lines.push(`| ${c.check} | **${c.status}** | ${c.mandatory ? 'yes' : 'no'} | ${detail} |`);
}
lines.push('');

const md = lines.join('\n');
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
}
process.stdout.write(md);

if (report.overall !== 'PASS') {
  process.exit(1);
}
