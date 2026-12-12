import * as assert from 'assert';
import * as path from 'path';
import type { LanguageModelChat } from 'vscode';
import { applyGeneration, generatePlan, validateSuggestions } from '../../src/utils/aiGeneration';
import { AICodeGroupTool } from '../../src/utils/aiCodeGroupTool';
import { resolveModel } from '../../src/utils/aiModels';
import { chatCommand } from '../../src/utils/chatRouting';
import { applyOffsetEdits } from '../../src/utils/annotations';
import { CancellationTokenSource, commands, LanguageModelTextPart, MockTextDocument, workspace, window, lm } from '../mocks/vscode';

describe('AI request and edit safety (GC-004/005/017/018)', () => {
    const source = 'function login() { return true; }\n';
    const response = JSON.stringify({annotations: [{line: 1, anchor: source.trim(), name: 'auth', description: 'login'}]});
    it('builds annotations locally without accepting replacement executable code', () => {
        const plan = validateSuggestions(response, source, 'javascript', 'test.js');
        assert.strictEqual(plan.generated, '// @group auth: login\n' + source);
        for (const value of ['Error: no model', 'Here is your code: @group auth', '{}', '{"annotations":"wrong"}']) {
            assert.throws(() => validateSuggestions(value, source, 'javascript', 'test.js'));
        }
    });
    it('rejects mismatched anchors, duplicate lines and invalid ranges', () => {
        for (const line of [0, -1, 1.5, 200]) {
            assert.throws(() => validateSuggestions(JSON.stringify({annotations: [{line, anchor: source.trim(), name: 'auth', description: ''}]}), source, 'javascript', 'a.js'));
        }
        assert.throws(() => validateSuggestions(response.replace('return true', 'return false'), source, 'javascript', 'a.js'));
    });
    it('rejects insertion into a multiline string', () => {
        const code = 'const text = `\nexample\n`;';
        const value = JSON.stringify({annotations: [{line: 2, anchor: 'example', name: 'fake', description: ''}]});
        assert.throws(() => validateSuggestions(value, code, 'javascript', 'a.js'), /inside a string/);
    });
    it('rejects generation inside a Python explicit line continuation with either line ending', () => {
        for (const eol of ['\n', '\r\n']) {
            const code = ['total = 1 + \\', '    2', ''].join(eol);
            const value = JSON.stringify({annotations: [{line: 2, anchor: '    2', name: 'total', description: ''}]});
            assert.throws(() => validateSuggestions(value, code, 'python', 'total.py'), /line continuation/);
        }
    });
    it('rejects generation inside SQL dollar-quoted strings', () => {
        for (const delimiter of ['$$', '$body$']) {
            const code = `SELECT ${delimiter}\nliteral data\n${delimiter};`;
            const value = JSON.stringify({annotations: [{line: 2, anchor: 'literal data', name: 'query', description: ''}]});
            assert.throws(() => validateSuggestions(value, code, 'sql', 'query.sql'), /inside a string/);
        }
    });
    it('rejects annotation text that terminates a surrounding SQL dollar quote', () => {
        for (const delimiter of ['$$', '$body$']) {
            const code = `SELECT ${delimiter}\nliteral data\n${delimiter};`;
            const value = JSON.stringify({annotations: [{line: 2, anchor: 'literal data', name: 'query',
                description: `Mention ${delimiter} -- @group nested: marker`}]});
            assert.throws(() => validateSuggestions(value, code, 'sql', 'query.sql'), /inside a string/);
        }
    });
    it('never applies stale or cancelled plans', async () => {
        const document = new MockTextDocument(source);
        const plan = validateSuggestions(response, source, 'javascript', 'a.js');
        const version = document.version;
        document.setText(source + 'newUserEdit();');
        await assert.rejects(applyGeneration(document as any, plan, version), /source changed/);
        await assert.rejects(applyGeneration(new MockTextDocument(source) as any, plan, 1, {isCancellationRequested: true} as any), /Cancelled/);
    });
    it('fails before making a request when already cancelled', async () => {
        let requests = 0;
        const model = {sendRequest: async () => { requests++; throw new Error('unexpected'); }};
        await assert.rejects(generatePlan(source, 'javascript', 'a.js', {isCancellationRequested: true} as any, model as any));
        assert.strictEqual(requests, 0);
    });
    it('passes cancellation to the model and rejects cancelled streaming', async () => {
        const token = {isCancellationRequested: false};
        const model = {sendRequest: async (_messages: unknown, _options: unknown, actualToken: unknown) => {
            assert.strictEqual(actualToken, token);
            return {text: (async function* () { yield '{'; token.isCancellationRequested = true; yield '}'; })()};
        }};
        await assert.rejects(generatePlan(source, 'javascript', 'a.js', token as any, model as any), /Cancelled/);
    });
    it('propagates missing models and request errors instead of returning them as code', async () => {
        const previous = lm.selectChatModels;
        lm.selectChatModels = async () => [];
        try { await assert.rejects(generatePlan(source, 'javascript', 'a.js'), /No language model/); }
        finally { lm.selectChatModels = previous; }
        await assert.rejects(generatePlan(source, 'javascript', 'a.js', undefined, {sendRequest: async () => { throw new Error('offline'); }} as any), /offline/);
    });
    it('uses the selected chat model when no workspace preference exists', async () => {
        const model = {id: 'chat-selected'};
        assert.strictEqual(await resolveModel(model as any), model);
    });
    it('preserves source and existing annotations when update produces no suggestions', async () => {
        const code = '// @group old: keep\n' + source;
        const model = {sendRequest: async () => ({text: (async function* () { yield '{"annotations":[]}'; })()})};
        const plan = await generatePlan(code, 'javascript', 'a.js', undefined, model as any, true);
        assert.strictEqual(plan.generated, code);
        assert.deepStrictEqual(plan.edits, []);
    });
    it('gives explicit slash commands precedence over prompt words', () => {
        assert.strictEqual(chatCommand('find', 'generate'), 'find');
        assert.strictEqual(chatCommand('find', 'refactor'), 'find');
        assert.strictEqual(chatCommand('navigate', 'list'), 'navigate');
        assert.strictEqual(chatCommand(undefined, 'find generate'), 'find');
    });
});

describe('AI tool file targeting', () => {
    const messages: { showInformationMessage(...args: unknown[]): Promise<string | undefined> } = window;
    const mockCommands: { executeCommand(...args: unknown[]): Promise<unknown> } = commands;
    const original = { active: window.activeTextEditor, open: workspace.openTextDocument, edit: workspace.applyEdit,
        message: messages.showInformationMessage, execute: mockCommands.executeCommand };
    let tool: AICodeGroupTool;
    let cancellation: CancellationTokenSource;
    let target: MockTextDocument;
    let active: MockTextDocument;
    let requests: string[];
    let applied: string[];
    let response: string;

    beforeEach(() => {
        target = new MockTextDocument('SELECT total FROM invoices;\n', 'sql', path.resolve('fixtures', 'target.sql'));
        active = new MockTextDocument('function unrelated() {}\n', 'javascript', path.resolve('fixtures', 'active.js'));
        window.activeTextEditor = { document: active };
        cancellation = new CancellationTokenSource();
        requests = [];
        applied = [];
        response = JSON.stringify({annotations: [{line: 1, anchor: target.getText().trim(), name: 'billing', description: 'Read invoices'}]});
        workspace.openTextDocument = async uri => {
            assert.strictEqual(uri.fsPath, target.uri.fsPath);
            return target;
        };
        messages.showInformationMessage = async () => 'Apply';
        workspace.applyEdit = async edit => {
            for (const change of edit.changes) {
                assert.strictEqual(change.uri.toString(), target.uri.toString());
                applied.push(change.uri.fsPath);
            }
            target.setText(applyOffsetEdits(target.getText(), edit.changes.map(change => ({
                start: target.offsetAt(change.range.start), end: target.offsetAt(change.range.end), text: change.text
            }))));
            return true;
        };
        const model: LanguageModelChat = {
            id: 'fixture', name: 'Fixture', vendor: 'test', family: 'test', version: '1', maxInputTokens: 1000,
            countTokens: async () => 0,
            sendRequest: async messages => {
                requests.push(JSON.stringify(messages));
                return {
                    text: (async function* () { yield response; })(),
                    stream: (async function* () { yield new LanguageModelTextPart(response); })()
                };
            }
        };
        tool = new AICodeGroupTool();
        tool.setModel(model);
    });

    afterEach(() => {
        cancellation.dispose();
        window.activeTextEditor = original.active;
        workspace.openTextDocument = original.open;
        workspace.applyEdit = original.edit;
        messages.showInformationMessage = original.message;
        mockCommands.executeCommand = original.execute;
    });

    for (const action of ['analyze', 'suggest', 'generate'] as const) {
        it(`${action} uses the requested file instead of the active editor`, async () => {
            const source = target.getText();
            messages.showInformationMessage = async () => {
                window.activeTextEditor = { document: new MockTextDocument('another();') };
                return 'Apply';
            };
            await tool.invoke({ input: { action, filePath: target.fileName }, toolInvocationToken: undefined }, cancellation.token);
            assert.strictEqual(requests.length, 1);
            assert.ok(requests[0].includes('SELECT total FROM invoices;'));
            assert.ok(requests[0].includes('sql source'));
            assert.ok(!requests[0].includes('unrelated'));
            assert.strictEqual(target.getText(), action === 'generate' ? '-- @group billing: Read invoices\n' + source : source);
            assert.deepStrictEqual(applied, action === 'generate' ? [target.fileName] : []);
            assert.strictEqual(active.getText(), 'function unrelated() {}\n');
        });
    }

    it('previews the requested file with no active editor', async () => {
        window.activeTextEditor = undefined;
        messages.showInformationMessage = async () => 'Show Diff';
        const preview = new MockTextDocument('', 'sql', '/preview.sql');
        workspace.openTextDocument = async input => {
            if (input.fsPath) {
                assert.strictEqual(input.fsPath, target.fileName);
                return target;
            }
            assert.strictEqual(input.content, '-- @group billing: Read invoices\n' + target.getText());
            return preview;
        };
        const calls: unknown[][] = [];
        mockCommands.executeCommand = async (...args) => { calls.push(args); };
        await tool.invoke({ input: { action: 'generate', filePath: target.fileName }, toolInvocationToken: undefined }, cancellation.token);
        assert.deepStrictEqual(calls, [['vscode.diff', target.uri, preview.uri, 'Proposed group annotations']]);
        assert.deepStrictEqual(applied, []);
    });

    it('does not fall back to the active editor for unreadable or relative paths', async () => {
        workspace.openTextDocument = async () => { throw new Error('Cannot read requested file'); };
        for (const [filePath, error] of [[target.fileName, /Cannot read requested file/], ['relative.sql', /absolute file path/]] as const) {
            await assert.rejects(tool.invoke({ input: { action: 'generate', filePath }, toolInvocationToken: undefined }, cancellation.token), error);
        }
        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(applied, []);
    });

    it('keeps supplied code non-editing and uses its path for language context', async () => {
        const code = 'SELECT 2;';
        response = JSON.stringify({annotations: [{line: 1, anchor: code, name: 'query', description: ''}]});
        workspace.openTextDocument = async () => assert.fail('Supplied code must not open the context file');
        messages.showInformationMessage = async () => assert.fail('Supplied code must not prompt to edit a document');
        const result = await tool.invoke({ input: { action: 'generate', code, filePath: target.fileName },
            toolInvocationToken: undefined }, cancellation.token);
        const part = result.content[0];
        assert.ok(part instanceof LanguageModelTextPart);
        assert.strictEqual(JSON.parse(part.value).code, '-- @group query: \n' + code);
        assert.ok(!requests[0].includes('unrelated'));
        assert.deepStrictEqual(applied, []);
    });

    it('retains active-editor generation when no path or code is supplied', async () => {
        window.activeTextEditor = { document: target };
        workspace.openTextDocument = async () => assert.fail('The active document is already available');
        await tool.invoke({ input: { action: 'generate' }, toolInvocationToken: undefined }, cancellation.token);
        assert.deepStrictEqual(applied, [target.fileName]);
    });

    it('rejects target changes made while the confirmation is open', async () => {
        messages.showInformationMessage = async () => {
            target.setText('SELECT edited FROM invoices;\n');
            return 'Apply';
        };
        await assert.rejects(tool.invoke({ input: { action: 'generate', filePath: target.fileName },
            toolInvocationToken: undefined }, cancellation.token), /source changed/);
        assert.deepStrictEqual(applied, []);
        assert.strictEqual(target.getText(), 'SELECT edited FROM invoices;\n');
    });

    it('stops when cancelled while opening the requested document', async () => {
        workspace.openTextDocument = async () => {
            cancellation.cancel();
            return target;
        };
        await assert.rejects(tool.invoke({ input: { action: 'generate', filePath: target.fileName },
            toolInvocationToken: undefined }, cancellation.token), /Cancelled/);
        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(applied, []);
    });
});
