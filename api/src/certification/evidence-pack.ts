/**
 * Evidence pack (CMSR-83): `pnpm cert:evidence [runDate]`. Reads evidence/<runDate>/T##/result.json written by the run and
 * produces summary.md (PASS/FAIL per test, environment, commit, software version, compliance coverage), compliance-matrix.xls
 * (the 75 rows with their evidence status, opens in Excel) and evidence/<runDate>.zip. No database needed.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { toExcelFile } from '../modules/reports/tableExport.js';

const repo = path.resolve(process.cwd(), '..');
const runDate = process.argv[2] ?? readdirSync(path.join(repo, 'evidence')).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().at(-1);
if (!runDate) throw new Error('No evidence found: run `pnpm cert:run` first');
const dir = path.join(repo, 'evidence', runDate);

type Result = { id: string; title: string; rraRows: string; status: 'PASS' | 'FAIL'; error?: string; environment: string; banner: string; durationMs: number; finishedAt: string };
const results = new Map<string, Result>();
for (let n = 1; n <= 28; n += 1) {
  const id = `T${String(n).padStart(2, '0')}`;
  const file = path.join(dir, id, 'result.json');
  if (existsSync(file)) results.set(id, JSON.parse(readFileSync(file, 'utf8')) as Result);
}
const matrix = JSON.parse(readFileSync(path.join(repo, 'docs/certification/compliance-matrix.json'), 'utf8')) as { id: number; section: string; requirement: string; tests: string[]; howMet: string; evidencePath: string; documentRef: string; kind: string; docStatus?: string }[];

const sh = (command: string) => {
  try {
    return execSync(command, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
};
const environment = [...new Set([...results.values()].map((r) => r.environment))].join(', ') || 'unknown';
const banner = [...results.values()][0]?.banner ?? 'unknown';
const passed = [...results.values()].filter((r) => r.status === 'PASS').length;
const statusOf = (tests: string[], kind: string, docStatus?: string) => {
  if (kind === 'DOCUMENT') return docStatus === 'WRITTEN' ? 'DOCUMENT WRITTEN' : docStatus === 'TEMPLATE' ? 'TEMPLATE (owner fills)' : 'DOCUMENT PENDING';
  const all = tests.map((t) => results.get(t)?.status);
  if (all.length && all.every((s) => s === 'PASS')) return kind.includes('MANUAL') ? 'PASS (automated) + MANUAL CHECK' : 'PASS';
  if (!all.length) return 'EVIDENCE IN CODE (no run test)';
  return all.some((s) => s === 'FAIL') ? 'FAIL' : 'NOT RUN';
};
const rowStatus = matrix.map((row) => ({ ...row, status: statusOf(row.tests, row.kind, row.docStatus) }));
const rowsPass = rowStatus.filter((r) => r.status.startsWith('PASS') || r.status.startsWith('EVIDENCE') || r.status === 'DOCUMENT WRITTEN').length;

const table = ['| Test | Title | RRA rows | Result | Duration |', '|---|---|---|---|---|'];
for (let n = 1; n <= 28; n += 1) {
  const id = `T${String(n).padStart(2, '0')}`;
  const r = results.get(id);
  table.push(`| ${id} | ${r?.title ?? ''} | ${r?.rraRows ?? ''} | ${r ? r.status : 'NOT RUN'} | ${r ? `${r.durationMs} ms` : ''} |`);
}
const failures = [...results.values()].filter((r) => r.status === 'FAIL').map((r) => `- ${r.id}: ${r.error}`);
writeFileSync(
  path.join(dir, 'summary.md'),
  `# Certification run ${runDate}\n\n**${banner}**\n\n- Environment: ${environment}\n- Result: ${passed}/28 tests PASS\n- Compliance rows with evidence: ${rowsPass}/75 (documents to be completed by the owner: ${rowStatus.filter((r) => r.status.startsWith('TEMPLATE') || r.status === 'DOCUMENT PENDING').length}; manual checks: docs/certification/manual-checks.md)\n- Software: ${process.env.CIS_NAME ?? 'ERP-CMSR'} ${process.env.CIS_VERSION ?? sh('node -p "require(\'./api/package.json\').version"')}\n- Git commit: ${sh('git rev-parse --short HEAD')} (${sh('git branch --show-current')})\n- Generated: ${new Date().toISOString()}\n\n${table.join('\n')}\n${failures.length ? `\n## Failures\n\n${failures.join('\n')}\n` : ''}\n> A MOCK run proves the CIS against the VSDC simulator only. It is not valid for RRA: the 28 tests must be re-run on the RRA Test VSDC with the approved TIN, branch id and device serial (CERT_ENV=OFFICIAL).\n`,
);
const xls = toExcelFile({
  kind: 'sales', title: 'Compliance matrix', from: null, to: null, truncated: false, totals: null,
  columns: ['No', 'Section', 'Requirement', 'Tests', 'Evidence status', 'How the requirement is met (comment)', 'Evidence path', 'Document reference'].map((label, i) => ({ key: String(i), label, align: 'left' as const })),
  rows: rowStatus.map((r) => ({ 0: r.id, 1: r.section, 2: r.requirement, 3: r.tests.join(', '), 4: r.status, 5: r.howMet, 6: r.evidencePath, 7: r.documentRef })),
});
writeFileSync(path.join(dir, 'compliance-matrix.xls'), xls);
let zipped = 'skipped (zip not installed)';
try {
  execSync(`zip -rq "evidence/${runDate}.zip" "evidence/${runDate}"`, { cwd: repo, stdio: 'ignore' });
  zipped = `evidence/${runDate}.zip`;
} catch {
  /* zip is optional */
}
console.log(`${passed}/28 tests PASS · ${rowsPass}/75 rows with evidence · ${path.join('evidence', runDate, 'summary.md')} · ${zipped}`);
