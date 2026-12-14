/**
 * The compliance matrix (CMSR-83): 75 rows from the RRA application workbook. A row without howMet, evidencePath or documentRef
 * fails the run, every evidence file must exist, and every T01-T28 test must back at least one row.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

type Row = { id: number; section: string; requirement: string; tests: string[]; howMet: string; evidencePath: string; documentRef: string; kind: string };
const repo = path.resolve(process.cwd(), '..');
const rows = JSON.parse(readFileSync(path.join(repo, 'docs/certification/compliance-matrix.json'), 'utf8')) as Row[];

describe('compliance matrix (75 rows)', () => {
  it('has the 75 numbered rows of the RRA workbook, each with its requirement text', () => {
    expect(rows.map((row) => row.id)).toEqual(Array.from({ length: 75 }, (_, i) => i + 1));
    for (const row of rows) expect(row.requirement.length, `row ${row.id}`).toBeGreaterThan(8);
  });

  it('gives every row how it is met, an evidence file and a document reference that exist', () => {
    for (const row of rows) {
      expect(row.howMet.trim().length, `row ${row.id} howMet`).toBeGreaterThan(20);
      expect(row.evidencePath, `row ${row.id} evidencePath`).toBeTruthy();
      expect(existsSync(path.join(repo, row.evidencePath)), `row ${row.id}: ${row.evidencePath}`).toBe(true);
      expect(row.documentRef, `row ${row.id} documentRef`).toBeTruthy();
      expect(existsSync(path.join(repo, row.documentRef)), `row ${row.id}: ${row.documentRef}`).toBe(true);
    }
  });

  it('backs every row that names tests with a certification file, and every test with a row', () => {
    const named = new Set(rows.flatMap((row) => row.tests));
    for (const id of named) expect(existsSync(path.join(repo, `api/src/certification/${id}.cert.test.ts`)), id).toBe(true);
    for (let n = 1; n <= 28; n += 1) {
      const id = `T${String(n).padStart(2, '0')}`;
      expect(existsSync(path.join(repo, `api/src/certification/${id}.cert.test.ts`)), `${id} file`).toBe(true);
      expect(named.has(id), `${id} is not referenced by any compliance row`).toBe(true);
    }
  });

  it('marks the document rows as documents, not as automated evidence', () => {
    expect(rows.filter((row) => row.kind === 'DOCUMENT').map((row) => row.id)).toEqual([1, 2, 3, 4, 5]);
  });
});
