import * as assert from 'assert';
import type { TextDocument } from 'vscode';
import { CodeGroup } from '../../src/groupDefinition';
import { captureBookmarkAnchor, prepareBookmarkResolver, resolveBookmarkLine } from '../../src/utils/bookmarkAnchors';
import { commands, MockTextDocument } from '../mocks/vscode';

function source(text: string): TextDocument {
    return new MockTextDocument(text) as unknown as TextDocument;
}

async function bookmark(text: string, line: number): Promise<CodeGroup> {
    const document = source(text);
    return { functionality: 'checkout', filePath: document.fileName, ...await captureBookmarkAnchor(document, line) };
}

describe('Bookmark anchors', () => {
    const mockCommands: { executeCommand(...args: unknown[]): Promise<unknown> } = commands;
    const originalExecute = mockCommands.executeCommand;
    afterEach(() => { mockCommands.executeCommand = originalExecute; });

    it('follows a unique line through inserted lines, indentation and CRLF', async () => {
        const group = await bookmark('init();\n  charge();\nfinish();', 1);
        assert.deepStrictEqual(group.lineNumbers, [2]);
        assert.strictEqual(group.anchor, 'charge();');
        const moved = source('log();\r\ninit();\r\n    charge();\r\nfinish();');
        assert.strictEqual(await resolveBookmarkLine(group, moved), 2);
    });

    it('uses the surrounding lines to distinguish identical statements', async () => {
        const original = 'cash();\npay();\nrecord();\ncard();\npay();\nreceipt();';
        const group = await bookmark(original, 4);
        assert.strictEqual(await resolveBookmarkLine(group, source('log();\n' + original)), 5);
    });

    it('leaves a copied block or missing target unresolved even when a candidate is at the old line', async () => {
        const block = 'charge();\npay();\nreceipt();';
        const group = await bookmark(block, 1);
        assert.strictEqual(await resolveBookmarkLine(group, source(block + '\n' + block)), undefined);
        assert.strictEqual(await resolveBookmarkLine(group, source('charge();\nrefund();\nreceipt();')), undefined);
    });

    it('keeps indistinguishable lines navigable in the exact captured document', async () => {
        const block = 'prepare();\npay();\nrecord();';
        const original = block + '\n' + block;
        const first = await bookmark(original, 1);
        const second = await bookmark(original, 4);
        const resolve = await prepareBookmarkResolver(source(original), false);
        assert.ok(first.fingerprint);
        assert.strictEqual(resolve(first), 1);
        assert.strictEqual(resolve(second), 4);
        assert.strictEqual(resolve({ ...first, lineNumbers: [1] }), undefined);
        assert.strictEqual(await resolveBookmarkLine(second, source(original + '\nlog();')), undefined);
    });

    it('resolves multiple same-text declarations using one language outline', async () => {
        const original = 'class Card {\npay() {}\n}\nclass Cash {\npay() {}\n}';
        let requests = 0;
        mockCommands.executeCommand = async () => {
            requests++;
            return ['Card', 'Cash'].map((name, i) => ({
                name, selectionRange: { start: { line: 3 * i } }, children: [
                    { name: 'pay', selectionRange: { start: { line: 3 * i + 1 } }, children: [] }
                ]
            }));
        };
        const first = await bookmark(original, 1);
        const second = await bookmark(original, 4);
        assert.strictEqual(first.fingerprint, undefined);
        requests = 0;
        const resolve = await prepareBookmarkResolver(source(original), true);
        assert.strictEqual(resolve({ ...first, lineNumbers: [5] }), 1);
        assert.strictEqual(resolve({ ...second, lineNumbers: [2] }), 4);
        assert.strictEqual(requests, 1);
    });

    it('records a qualified declaration and follows it across a signature change', async () => {
        function classSymbol(line: number) {
            const child = { name: 'charge', selectionRange: { start: { line } }, children: [] };
            return { name: 'Payments', selectionRange: { start: { line: 0 } }, children: [child] };
        }
        mockCommands.executeCommand = async () => [classSymbol(1)];
        const group = await bookmark('class Payments {\ncharge() {\npay();\n}\n}', 1);
        assert.strictEqual(group.symbol, 'Payments.charge');
        const statement = await bookmark('class Payments {\ncharge() {\npay();\n}\n}', 2);
        assert.strictEqual(statement.symbol, undefined);
        mockCommands.executeCommand = async () => [classSymbol(2)];
        assert.strictEqual(await resolveBookmarkLine(group, source('class Payments {\n// changed\ncharge(amount) {}\n}')), 2);
        mockCommands.executeCommand = async () => [{ ...classSymbol(1), name: 'Invoices' }];
        assert.strictEqual(await resolveBookmarkLine(group, source('class Invoices {\ncharge() {\n}\n}')), undefined);
    });

    it('uses source text when the symbol provider fails and rejects blank anchors', async () => {
        mockCommands.executeCommand = async () => { throw new Error('Provider unavailable'); };
        const group = await bookmark('pay();', 0);
        assert.strictEqual(await resolveBookmarkLine({ ...group, symbol: 'pay' }, source('\npay();')), 1);
        await assert.rejects(captureBookmarkAnchor(source('    '), 0), /nonblank/);
    });
});
