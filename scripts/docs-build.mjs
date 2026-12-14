#!/usr/bin/env node
/**
 * pnpm docs:build (CMSR-84): turns the Markdown sources in docs/ into PDFs in dist/docs/ and copies the user manual to
 * backoffice/public/manual/ so Help > User manual opens it. No Pandoc needed: a small Markdown renderer below feeds
 * headless Chrome/Chromium (set CHROME_PATH if it is not found).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist/docs');
const version = process.env.CIS_VERSION ?? '1.0.0';

const chrome = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((candidate) => candidate && existsSync(candidate));
if (!chrome) {
  console.error('Chrome or Chromium not found. Set CHROME_PATH.');
  process.exit(1);
}

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(text, base) {
  return esc(text)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, src) => {
      const file = path.resolve(base, src);
      return existsSync(file) ? `<img alt="${alt}" src="${pathToFileURL(file).href}">` : `<em class="missing">[${alt || src}: screenshot not generated]</em>`;
    })
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, href) => (/^https?:/.test(href) ? `<a href="${href}">${label}</a>` : label))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
}
export function render(markdown, base) {
  const lines = markdown.replace(/\r/g, '').split('\n');
  const html = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const code = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
      html.push(`<pre>${esc(code.join('\n'))}</pre>`);
    } else if (/^#{1,4} /.test(line)) {
      const level = line.match(/^#+/)[0].length;
      html.push(`<h${level}>${inline(line.replace(/^#+ /, ''), base)}</h${level}>`);
    } else if (/^\|/.test(line) && /^\|[\s:|-]+\|?$/.test(lines[i + 1] ?? '')) {
      const cells = (row) => row.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const body = [];
      while (i < lines.length && /^\|/.test(lines[i])) body.push(cells(lines[i++]));
      i -= 1;
      html.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c, base)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c, base)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else if (/^\s*([-*]|\d+\.) /.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i])) items.push(inline(lines[i++].replace(/^\s*([-*]|\d+\.) /, ''), base));
      i -= 1;
      html.push(`<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${x}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
    } else if (/^> /.test(line)) {
      const quote = [];
      while (i < lines.length && /^> ?/.test(lines[i])) quote.push(lines[i++].replace(/^> ?/, ''));
      i -= 1;
      html.push(`<blockquote>${inline(quote.join(' '), base)}</blockquote>`);
    } else if (line.trim()) {
      const para = [line];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|```|\||\s*([-*]|\d+\.) |> )/.test(lines[i + 1])) para.push(lines[++i]);
      html.push(`<p>${inline(para.join(' '), base)}</p>`);
    }
  }
  return html.join('\n');
}

const css = `body{font:11pt/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1e293b;margin:0}
h1{font-size:22pt;border-bottom:2px solid #2563eb;padding-bottom:6px;margin-top:28px;page-break-before:always}h1:first-child{page-break-before:avoid}
h2{font-size:15pt;margin-top:22px}h3{font-size:12pt}img{max-width:100%;border:1px solid #e2e8f0;border-radius:6px;margin:6px 0}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:9.5pt}th,td{border:1px solid #cbd5e1;padding:5px 8px;text-align:left;vertical-align:top}th{background:#f1f5f9}
code{background:#f1f5f9;border-radius:3px;padding:0 3px;font-size:90%}pre{background:#0f172a;color:#e2e8f0;padding:10px;border-radius:6px;font-size:9pt;white-space:pre-wrap}
blockquote{border-left:4px solid #f59e0b;background:#fffbeb;margin:10px 0;padding:6px 12px}.missing{color:#b45309}
.cover{height:90vh;display:flex;flex-direction:column;justify-content:center}.cover h1{border:0;font-size:34pt;page-break-before:avoid}.cover p{font-size:13pt;color:#475569}`;

const docs = [
  { name: 'ERP-CMSR-user-manual', title: 'User manual', files: () => sorted('docs/user-manual') },
  { name: 'ERP-CMSR-installation-guide', title: 'Installation guide', files: () => ['docs/install/README.md'] },
  { name: 'ERP-CMSR-programming-manual', title: 'Programming and configuration manual', files: () => ['docs/programming-manual/README.md'] },
  { name: 'ERP-CMSR-brochure', title: 'Product brochure', files: () => ['docs/brochure.md'], cover: false },
  { name: 'ERP-CMSR-warranty-statement', title: 'Product warranty statement', files: () => ['docs/warranty-statement.md'], cover: false },
  { name: 'ERP-CMSR-application-checklist', title: 'RRA application checklist', files: () => ['docs/certification/application-checklist.md'], cover: false },
];
function sorted(dir) {
  return readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.md')).sort().map((f) => `${dir}/${f}`);
}

mkdirSync(out, { recursive: true });
const tmp = path.join(out, '.tmp');
mkdirSync(tmp, { recursive: true });
for (const doc of docs) {
  const body = doc.files()
    .map((file) => render(readFileSync(path.join(root, file), 'utf8'), path.dirname(path.join(root, file))))
    .join('\n');
  const cover = doc.cover === false ? '' : `<div class="cover"><h1>ERP-CMSR</h1><p><strong>${doc.title}</strong></p><p>Certified Invoicing System for the RRA VSDC<br>Version ${version}</p></div>`;
  const html = path.join(tmp, `${doc.name}.html`);
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><title>ERP-CMSR ${doc.title}</title><style>${css}</style>${cover}${body}`);
  const pdf = path.join(out, `${doc.name}.pdf`);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-pdf-header-footer', `--print-to-pdf=${pdf}`, pathToFileURL(html).href], { stdio: 'ignore' });
  if (!existsSync(pdf)) throw new Error(`PDF not written: ${doc.name}`);
  console.log(`✓ ${path.relative(root, pdf)}`);
}
rmSync(tmp, { recursive: true, force: true });
const publicDir = path.join(root, 'backoffice/public/manual');
mkdirSync(publicDir, { recursive: true });
copyFileSync(path.join(out, 'ERP-CMSR-user-manual.pdf'), path.join(publicDir, 'ERP-CMSR-user-manual.pdf'));
console.log('✓ backoffice/public/manual/ERP-CMSR-user-manual.pdf (Help > User manual)');
