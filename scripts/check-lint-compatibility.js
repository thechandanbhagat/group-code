// Optional integration check. Tool setup and tested scope: docs/LINT_COMPATIBILITY.md.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'artifacts/lint-compatibility');
const fixtures = path.join(directory, 'fixtures');
const toolRequire = createRequire(path.join(directory, 'tools/package.json'));
const sqlfluff = path.join(directory, 'venv', process.platform === 'win32' ? 'Scripts/sqlfluff.exe' : 'bin/sqlfluff');
const { formatAnnotation } = require('../out/tests/src/utils/annotations');
const results = [];

function write(name, content) {
  const filename = path.join(fixtures, name);
  fs.writeFileSync(filename, content);
  return filename;
}

function record(name, actual, expected) {
  assert.deepEqual(actual, expected, name);
  results.push({ name, diagnostics: actual });
  console.log(`PASS ${name}${actual.length ? ` (expected: ${actual.join(', ')})` : ''}`);
}

async function main() {
  fs.mkdirSync(fixtures, { recursive: true });
  const load = async name => import(pathToFileURL(toolRequire.resolve(name)).href);
  const [{ ESLint }, { default: js }, { default: ts }, { default: stylistic }, { default: jsdoc }] =
    await Promise.all(['eslint', '@eslint/js', 'typescript-eslint', '@stylistic/eslint-plugin', 'eslint-plugin-jsdoc'].map(load));
  const configs = [js.configs.recommended,
    ...ts.configs.recommended.map(config => ({ ...config, files: ['**/*.ts'] })),
    { plugins: { '@stylistic': stylistic, jsdoc }, rules: {
      '@stylistic/spaced-comment': ['error', 'always'],
      'no-warning-comments': 'error',
      'jsdoc/check-tag-names': 'error',
    } },
  ];
  async function lint(name, code, expected = [], rules = {}) {
    const filename = write(name, code);
    const eslint = new ESLint({ cwd: root, overrideConfigFile: true,
      overrideConfig: [...configs, { rules }] });
    const [result] = await eslint.lintText(code, { filePath: filename });
    record(`ESLint ${name}`, result.messages.map(message => message.ruleId), expected);
  }

  const name = 'Checkout > Payments';
  const description = 'Calculate checkout total';
  const jsTag = formatAnnotation(name, description, 'javascript');
  const tsTag = formatAnnotation(name, description, 'typescript');
  const sqlTag = formatAnnotation(name, 'Read paid orders', 'sql');
  const longDescription = 'Explain the payment processing boundary and how the order total is calculated before charging the customer';
  const bodies = {
    js: 'export function total(price, tax) {\n    return price + tax;\n}\n',
    ts: 'export function total(price: number, tax: number): number {\n    return price + tax;\n}\n',
  };
  for (const [extension, code] of Object.entries(bodies)) {
    const tag = extension === 'js' ? jsTag : tsTag;
    await lint(`baseline.${extension}`, code);
    await lint(`standalone.${extension}`, `${tag}\n${code}`);
    await lint(`indented.${extension}`, code.replace('    return', `    ${tag}\n    return`));
    await lint(`inline.${extension}`, code.replace('return price + tax;', `return price + tax; ${tag}`));
    await lint(`documented.${extension}`, `${tag}\n/** Calculate the total. */\n${code}`);
  }
  await lint('block.js', `/* ${jsTag.slice(3)} */\n${bodies.js}`);
  await lint('jsdoc-group.js', `/**\n * ${jsTag.slice(3)}\n */\n${bodies.js}`);
  await lint('jsdoc-unknown-control.js', `/** @unknownNavigationTag Payments */\n${bodies.js}`, ['jsdoc/check-tag-names']);
  await lint('long.js', `${formatAnnotation(name, longDescription, 'javascript')}\n${bodies.js}`,
    ['@stylistic/max-len'], { '@stylistic/max-len': ['error', { code: 80, comments: 80 }] });
  await lint('spacing-never.js', `${jsTag}\n${bodies.js}`, ['@stylistic/spaced-comment'],
    { '@stylistic/spaced-comment': ['error', 'never'] });
  // Ordinary bookmarks encounter the same comment policies; positive controls
  // also ensure rules are active rather than silently ignoring the fixtures.
  await lint('bookmark-spacing-never.js', `// Bookmark: payments\n${bodies.js}`, ['@stylistic/spaced-comment'],
    { '@stylistic/spaced-comment': ['error', 'never'] });
  await lint('todo-control.js', `// TODO: finish payments\n${bodies.js}`, ['no-warning-comments']);

  const sql = 'select\n    order_id,\n    total\nfrom orders\nwhere status = \'paid\';\n';
  const sqlFiles = [
    write('baseline.sql', sql),
    write('standalone.sql', `${sqlTag}\n${sql}`),
    write('indented.sql', sql.replace('    order_id,', `    ${sqlTag}\n    order_id,`)),
    write('inline.sql', sql.replace('    order_id,', `    order_id, ${sqlTag}`)),
    write('long.sql', `${formatAnnotation(name, longDescription, 'sql')}\n${sql}`),
    write('bookmark-long.sql', `-- Bookmark: ${longDescription}\n${sql}`),
  ];
  for (const dialect of ['ansi', 'postgres', 'tsql']) {
    const run = spawnSync(sqlfluff, ['lint', '--ignore-local-config', '--disable-noqa', '--disregard-sqlfluffignores',
      '--dialect', dialect, '--format', 'json', ...sqlFiles], { encoding: 'utf8', cwd: directory });
    if (run.error) throw run.error;
    assert.equal(run.status, 1, `SQLFluff ${dialect} should report the long-comment controls: ${run.stderr}`);
    const files = JSON.parse(run.stdout);
    assert.equal(files.length, sqlFiles.length, 'SQLFluff must check every fixture');
    for (const file of files) {
      const filename = path.basename(file.filepath);
      record(`SQLFluff ${dialect} ${filename}`, file.violations.map(violation => violation.code),
        filename.includes('long') ? ['LT05'] : []);
    }
  }
  const sqlVersion = spawnSync(sqlfluff, ['--version'], { encoding: 'utf8' });
  assert.equal(sqlVersion.status, 0);
  const versions = Object.fromEntries(['eslint', '@eslint/js', 'typescript-eslint', 'typescript',
    '@stylistic/eslint-plugin', 'eslint-plugin-jsdoc'].map(pkg => [pkg,
    JSON.parse(fs.readFileSync(path.join(directory, 'tools/node_modules', pkg, 'package.json'), 'utf8')).version]));
  fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify({
    node: process.version, versions, sqlfluff: sqlVersion.stdout.trim(), results,
  }, null, 2) + '\n');
  console.log(`Verified ${results.length} cases. Fixtures and results: ${directory}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
