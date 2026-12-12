// @group UnitTests > FileUtils : Tests for file utility functions - type detection, name parsing, line ranges

import * as assert from 'assert';
import { promises as fs } from 'fs';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import { CodeGroup } from '../../src/groupDefinition';
import { getFileType, getFileName, getSupportedExtensions, isSupportedFileType, getSupportedFilesGlobPattern, rangesToLineNumbers, loadCodeGroups, loadFunctionalities, saveCodeGroups } from '../../src/utils/fileUtils';

describe('fileUtils', () => {

    // @group UnitTests > GetFileType : Tests for getFileType function
    describe('getFileType()', () => {
        it('should extract extension from a simple file path', () => {
            assert.strictEqual(getFileType('/path/to/file.ts'), 'ts');
        });

        it('should extract extension from a Windows path', () => {
            assert.strictEqual(getFileType('C:\\Users\\test\\file.js'), 'js');
        });

        it('should return lowercase extension', () => {
            assert.strictEqual(getFileType('/path/file.TSX'), 'tsx');
        });

        it('should handle dotfiles', () => {
            // .gitignore has no extension before the dot, but lastIndexOf('.') returns 0
            const result = getFileType('.gitignore');
            assert.strictEqual(result, 'gitignore');
        });

        it('should return empty string for no extension', () => {
            assert.strictEqual(getFileType('LICENSE'), '');
            assert.strictEqual(getFileType('Makefile'), 'makefile');
            assert.strictEqual(getFileType('/project/Dockerfile'), 'dockerfile');
        });

        it('should return empty string for undefined', () => {
            assert.strictEqual(getFileType(undefined), '');
        });

        it('should return empty string for empty string', () => {
            assert.strictEqual(getFileType(''), '');
        });

        it('should handle multiple dots in path', () => {
            assert.strictEqual(getFileType('/path/to/file.test.ts'), 'ts');
        });

        it('should handle deeply nested paths', () => {
            assert.strictEqual(getFileType('/a/b/c/d/e/file.py'), 'py');
        });
    });

    // @group UnitTests > GetFileName : Tests for getFileName function
    describe('getFileName()', () => {
        it('should extract filename from Unix path', () => {
            assert.strictEqual(getFileName('/path/to/file.ts'), 'file.ts');
        });

        it('should extract filename from Windows path', () => {
            assert.strictEqual(getFileName('C:\\Users\\test\\file.js'), 'file.js');
        });

        it('should return "Unknown file" for null', () => {
            assert.strictEqual(getFileName(null), 'Unknown file');
        });

        it('should return "Unknown file" for undefined', () => {
            assert.strictEqual(getFileName(undefined), 'Unknown file');
        });

        it('should return "Unknown file" for empty string', () => {
            assert.strictEqual(getFileName(''), 'Unknown file');
        });

        it('should return the string itself if no slashes', () => {
            assert.strictEqual(getFileName('file.ts'), 'file.ts');
        });

        it('should handle path ending with slash gracefully', () => {
            // If path is "/path/to/dir/", lastSlashIndex is at the end
            // The function should handle this edge case
            const result = getFileName('/path/to/dir/');
            assert.ok(typeof result === 'string');
        });
    });

    // @group UnitTests > SupportedExtensions : Tests for supported file type functions
    describe('getSupportedExtensions()', () => {
        it('should return a non-empty array', () => {
            const extensions = getSupportedExtensions();
            assert.ok(Array.isArray(extensions));
            assert.ok(extensions.length > 0);
        });

        it('should include common extensions', () => {
            const extensions = getSupportedExtensions();
            assert.ok(extensions.includes('js'));
            assert.ok(extensions.includes('ts'));
            assert.ok(extensions.includes('py'));
            assert.ok(extensions.includes('java'));
            assert.ok(extensions.includes('cs'));
            assert.ok(extensions.includes('go'));
            assert.ok(extensions.includes('rs'));
            assert.ok(extensions.includes('rb'));
            assert.ok(extensions.includes('php'));
        });

        it('should include shell script extensions', () => {
            const extensions = getSupportedExtensions();
            assert.ok(extensions.includes('sh'));
            assert.ok(extensions.includes('bash'));
            assert.ok(extensions.includes('ps1'));
        });

        it('should return a copy (not mutate internal state)', () => {
            const ext1 = getSupportedExtensions();
            ext1.push('fakext');
            const ext2 = getSupportedExtensions();
            assert.ok(!ext2.includes('fakext'));
        });
    });

    // @group UnitTests > IsSupportedFileType : Tests for isSupportedFileType function
    describe('isSupportedFileType()', () => {
        it('should return true for JavaScript', () => {
            assert.strictEqual(isSupportedFileType('js'), true);
        });

        it('should return true for TypeScript', () => {
            assert.strictEqual(isSupportedFileType('ts'), true);
        });

        it('should return true for Python', () => {
            assert.strictEqual(isSupportedFileType('py'), true);
        });

        it('should be case-insensitive', () => {
            assert.strictEqual(isSupportedFileType('JS'), true);
            assert.strictEqual(isSupportedFileType('Ts'), true);
        });

        it('should return false for unsupported types', () => {
            assert.strictEqual(isSupportedFileType('exe'), false);
            assert.strictEqual(isSupportedFileType('dll'), false);
            assert.strictEqual(isSupportedFileType('png'), false);
        });

        it('should return false for empty string', () => {
            assert.strictEqual(isSupportedFileType(''), false);
        });
    });

    // @group UnitTests > GlobPattern : Tests for getSupportedFilesGlobPattern function
    describe('getSupportedFilesGlobPattern()', () => {
        it('should include patterns for extensions and special filenames', () => {
            const pattern = getSupportedFilesGlobPattern();
            assert.ok(pattern.startsWith('**/{*.{'));
            assert.ok(pattern.includes('Dockerfile'));
            assert.ok(pattern.includes('Makefile'));
        });

        it('should end with }', () => {
            const pattern = getSupportedFilesGlobPattern();
            assert.ok(pattern.endsWith('}'));
        });

        it('should contain common extensions', () => {
            const pattern = getSupportedFilesGlobPattern();
            assert.ok(pattern.includes('js'));
            assert.ok(pattern.includes('ts'));
            assert.ok(pattern.includes('py'));
        });
    });

    // @group UnitTests > RangesToLineNumbers : Tests for rangesToLineNumbers parsing and validation
    describe('rangesToLineNumbers()', () => {
        it('converts a simple range to line numbers', () => {
            assert.deepStrictEqual(rangesToLineNumbers('8-11'), [8, 9, 10, 11]);
        });

        it('converts multiple ranges', () => {
            assert.deepStrictEqual(rangesToLineNumbers('8-11,15-18'), [8, 9, 10, 11, 15, 16, 17, 18]);
        });

        it('converts a single line number', () => {
            assert.deepStrictEqual(rangesToLineNumbers('5'), [5]);
        });

        it('converts mixed single and range', () => {
            assert.deepStrictEqual(rangesToLineNumbers('1,3-5,7'), [1, 3, 4, 5, 7]);
        });

        it('returns empty array for empty string', () => {
            assert.deepStrictEqual(rangesToLineNumbers(''), []);
        });

        it('ignores inverted range where start > end', () => {
            assert.deepStrictEqual(rangesToLineNumbers('11-8'), []);
        });

        it('ignores zero and negative line numbers', () => {
            assert.deepStrictEqual(rangesToLineNumbers('0'), []);
            assert.deepStrictEqual(rangesToLineNumbers('-1'), []);
        });

        it('ignores malformed range with more than one dash (e.g. "8--11")', () => {
            // "8--11" splits into ["8", "", "11"] — 3 parts, not 2, so skipped
            assert.deepStrictEqual(rangesToLineNumbers('8--11'), []);
        });

        it('ignores range with three parts', () => {
            assert.deepStrictEqual(rangesToLineNumbers('8-11-14'), []);
        });

        it('handles whitespace around ranges', () => {
            assert.deepStrictEqual(rangesToLineNumbers(' 3-5 '), [3, 4, 5]);
        });

        it('returns empty for non-numeric input', () => {
            assert.deepStrictEqual(rangesToLineNumbers('abc'), []);
        });
    });
});

describe('bookmarks in codegroups.json', () => {
    let root: string;
    let indexPath: string;
    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'groupcode-bookmark-store-'));
        await fs.mkdir(path.join(root, '.groupcode'));
        indexPath = path.join(root, '.groupcode', 'codegroups.json');
    });
    afterEach(() => fs.rm(root, {recursive: true, force: true}));

    it('preserves externally edited bookmarks across stale scans and updates the derived index', async () => {
        const bookmark = {
            source: 'bookmark', functionality: 'navigation > save', filePath: 'src/editor.ts',
            lineNumbers: '8', symbol: 'Editor.save', anchor: 'save() {', before: 'class Editor {', after: 'write();'
        };
        await fs.writeFile(indexPath, JSON.stringify({ts: [bookmark]}));
        const loaded = await loadCodeGroups(root, true);
        const [entry] = loaded!.get('ts')!;
        assert.ok(entry.id);
        assert.strictEqual(entry.filePath, path.join(root, 'src', 'editor.ts'));
        const [same] = (await loadCodeGroups(root, true))!.get('ts')!;
        assert.strictEqual(same.id, entry.id);
        const comment: CodeGroup = {functionality: 'comment', filePath: path.join(root, 'app.ts'), lineNumbers: [1, 2]};

        const edited = {...bookmark, id: entry.id, description: 'Added outside the extension'};
        const externalJSON = JSON.stringify({ts: [edited]});
        await fs.writeFile(indexPath, externalJSON);
        const snapshot = new Map([['ts', [comment, entry]]]);
        const [unchanged] = await saveCodeGroups(root, snapshot, () => new Map());
        assert.strictEqual(unchanged.description, edited.description);
        assert.strictEqual(await fs.readFile(indexPath, 'utf8'), externalJSON);
        const [saved] = await saveCodeGroups(root, snapshot);
        assert.strictEqual(saved.description, edited.description);
        assert.deepStrictEqual(JSON.parse(await fs.readFile(indexPath, 'utf8')).ts, [
            {functionality: 'comment', filePath: 'app.ts', lineNumbers: '1-2'}, edited
        ]);
        assert.strictEqual((await loadFunctionalities(root))!.functionalities[entry.functionality].groupCount, 1);

        await saveCodeGroups(root, new Map(), new Map([[entry.id!, {...saved, functionality: 'Navigation'}]]));
        assert.strictEqual(JSON.parse(await fs.readFile(indexPath, 'utf8')).ts[0].functionality, 'comment');
        await fs.writeFile(indexPath, '{}'); // External deletion must also survive stale snapshots.
        assert.deepStrictEqual(await saveCodeGroups(root, snapshot), []);
    });

    it('persists explicit additions, changes, and removals while excluding editor state', async () => {
        const bookmark: CodeGroup = {
            source: 'bookmark', id: 'first', functionality: 'Docs', filePath: path.join(root, 'LICENSE'),
            anchor: 'Copyright', fingerprint: 'document-hash', lineNumbers: [2], isFavorite: true, needsReattachment: true
        };
        const [saved] = await saveCodeGroups(root, new Map(), new Map([['first', bookmark]]));
        assert.strictEqual(saved.id, 'first');
        assert.strictEqual(saved.fingerprint, bookmark.fingerprint);
        assert.strictEqual(saved.filePath, bookmark.filePath);
        const [record] = JSON.parse(await fs.readFile(indexPath, 'utf8')).plaintext;
        assert.deepStrictEqual(record, {
            source: 'bookmark', id: 'first', functionality: 'Docs', filePath: 'LICENSE', anchor: 'Copyright',
            fingerprint: 'document-hash', lineNumbers: '2'
        });

        await saveCodeGroups(root, new Map(), new Map([['first', {...bookmark, functionality: 'License'}]]));
        const reloaded = await loadCodeGroups(root, true);
        assert.strictEqual(reloaded!.get('plaintext')![0].functionality, 'License');
        await saveCodeGroups(root, new Map(), new Map([['first', null]]));
        assert.deepStrictEqual(await loadCodeGroups(root, true), new Map());
    });

    it('serializes simultaneous adds and passes the latest committed bookmarks to each edit', async () => {
        const seen: number[] = [];
        await Promise.all(['one', 'two', 'three', 'four'].map((id, index) =>
            saveCodeGroups(root, new Map(), current => {
                seen.push(current.size);
                return new Map([[id, {
                    source: 'bookmark', id, functionality: 'flow', filePath: path.join(root, 'a.js'),
                    anchor: id, lineNumbers: [index + 1]
                }]]);
            })
        ));
        assert.deepStrictEqual(seen, [0, 1, 2, 3]);
        const loaded = await loadCodeGroups(root, true);
        assert.deepStrictEqual(loaded!.get('js')!.map(item => item.id).sort(), ['four', 'one', 'three', 'two']);
        assert.deepStrictEqual((await fs.readdir(path.dirname(indexPath))).sort(), ['codegroups.json', 'functionalities.json']);
    });

    it('recovers a writer lock left behind by a terminated extension host', async () => {
        const pid = execFileSync(process.execPath, ['-p', 'process.pid'], {encoding: 'utf8'}).trim();
        const host = createHash('sha256').update(os.hostname()).digest('hex').slice(0, 16);
        await fs.mkdir(indexPath + '.lock');
        await fs.writeFile(path.join(indexPath + '.lock', `${host}.${pid}.abandoned`), '');
        await saveCodeGroups(root, new Map());
        assert.deepStrictEqual((await fs.readdir(path.dirname(indexPath))).sort(), ['codegroups.json', 'functionalities.json']);
    });

    it('leaves an invalid index untouched until the user repairs it', async () => {
        for (const contents of ['{"ts":', '{"ts":{}}', '{"ts":[{"source":"bookmark"}]}']) {
            await fs.writeFile(indexPath, contents);
            await assert.rejects(() => saveCodeGroups(root, new Map()));
            await assert.rejects(() => loadCodeGroups(root, true));
            assert.strictEqual(await fs.readFile(indexPath, 'utf8'), contents);
        }
    });
});
