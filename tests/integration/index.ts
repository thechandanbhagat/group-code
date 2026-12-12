import * as assert from 'assert';
import * as vscode from 'vscode';
import { CodeGroupProvider } from '../../src/codeGroupProvider';
import { insertAnnotation, removeAnnotations, renameEdits } from '../../src/utils/annotationEdits';
import { editAnnotations, parseAnnotations } from '../../src/utils/annotations';
import { applyGeneration, validateSuggestions } from '../../src/utils/aiGeneration';

export async function run(): Promise<void> {
    const extension = vscode.extensions.getExtension<{provider: CodeGroupProvider}>('thechandanbhagat.groupcode');
    assert.ok(extension, 'Packaged extension must be discoverable');
    const {provider} = await extension!.activate();
    assert.ok(provider, 'Activation must finish and return the provider');
    assert.ok(vscode.lm.tools.some(tool => tool.name === 'groupcode_generate'), 'Tool contribution must register in the real host');
    assert.ok(provider.getFunctionalities().includes('initial'), 'Startup scan must index the temporary workspace');
    const commands = await vscode.commands.getCommands(true);
    for (const name of ['groupCode.quickAddGroup', 'groupCode.removeAllGroups', 'groupCode.renameGroup', 'groupCode.rescanWorkspace',
        'groupCode.addBookmark', 'groupCode.reattachBookmark', 'groupCode.removeBookmark']) {
        assert.ok(commands.includes(name), `Missing command ${name}`);
    }
    const retry = async <T>(operation: () => Thenable<T>, stage: string): Promise<T> => {
        let error: unknown;
        for (let attempt = 0; attempt < 10; attempt++) {
            try { return await operation(); }
            catch (caught) {
                error = caught;
                if (!/EBUSY|EPERM/.test(String((caught as {code?: string}).code || caught)) || attempt === 9) { throw caught; }
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }
        throw new Error(`${stage}: ${String(error)}`);
    };
    const writeFile = (uri: vscode.Uri, contents: string) => retry(
        () => vscode.workspace.fs.writeFile(uri, Buffer.from(contents)), `write ${uri.fsPath}`);
    const deleteFile = (uri: vscode.Uri) => retry(
        () => vscode.workspace.fs.delete(uri), `delete ${uri.fsPath}`);
    const indexFile = async (uri: vscode.Uri) => provider.processFileOnSave(await vscode.workspace.openTextDocument(uri));
    const waitForGroup = async (name: string, present: boolean) => {
        // A native watcher or edit refresh can supersede a direct update while
        // it awaits filesystem checks. Observe the resulting index instead.
        const deadline = Date.now() + 10000;
        while (provider.getFunctionalities().includes(name) !== present && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        assert.strictEqual(provider.getFunctionalities().includes(name), present,
            `Index must ${present ? 'include' : 'remove'} ${name} after incremental processing`);
    };
    const root = vscode.workspace.workspaceFolders![0].uri;
    for (const name of ['sql', 'yaml', 'powershell', 'html', 'docker']) {
        assert.ok(provider.getFunctionalities().includes(name), `Packaged parser must support ${name}`);
    }

    const bookmarkFile = vscode.Uri.joinPath(root, 'bookmark-target.sql');
    const original = 'SELECT total\nFROM invoices;\n';
    await writeFile(bookmarkFile, original);
    const bookmarkDocument = await vscode.workspace.openTextDocument(bookmarkFile);
    await provider.addBookmark(bookmarkDocument, 1, 'Billing > Invoices');
    assert.strictEqual(bookmarkDocument.getText(), original);
    assert.strictEqual(bookmarkDocument.isDirty, false, 'Creating a bookmark must leave the source untouched');

    const leadingLines = '\n\n';
    const shifted = new vscode.WorkspaceEdit();
    shifted.insert(bookmarkFile, new vscode.Position(0, 0), leadingLines);
    assert.ok(await vscode.workspace.applyEdit(shifted));
    assert.ok(await bookmarkDocument.save());
    await vscode.commands.executeCommand('groupCode.rescanWorkspace');
    const bookmark = provider.getAllGroups().find(group => group.source === 'bookmark' && group.functionality === 'billing > invoices');
    assert.ok(bookmark, 'Rescanning a comment-free file must preserve its bookmark');
    await vscode.commands.executeCommand('groupCode.navigateToGroup', bookmark);
    const target = vscode.window.activeTextEditor;
    assert.strictEqual(target?.document.uri.toString(), bookmarkDocument.uri.toString());
    assert.deepStrictEqual([target!.selection.active.line, target!.selection.active.character], [3, 0]);
    assert.strictEqual(Buffer.from(await vscode.workspace.fs.readFile(bookmarkFile)).toString(), leadingLines + original);

    const watched = vscode.Uri.joinPath(root, 'lifecycle.js');
    await writeFile(watched, '// @group watched: created\nfunction watched() {}');
    // VS Code 1.99 does not raise watcher events for workspace.fs writes in its
    // test host. Exercise the same index lifecycle directly instead.
    await indexFile(watched);
    await waitForGroup('watched', true);
    const liveDocument = await vscode.workspace.openTextDocument(watched);
    await removeAnnotations(liveDocument);
    await provider.processFileOnSave(liveDocument);
    await waitForGroup('watched', false);
    await provider.processWorkspace();
    assert.ok(!provider.getFunctionalities().includes('watched'), 'Full scans must use the unsaved editor buffer');
    assert.ok(await liveDocument.save());
    const repeated = await provider.processWorkspace();
    assert.strictEqual(repeated.status, 'completed');
    assert.ok(repeated.reused > 0, 'A real host refresh must reuse unchanged parse results');
    const removable = vscode.Uri.joinPath(root, 'remove.js');
    await writeFile(removable, '// @group remove: deleted\nfunction remove() {}');
    await indexFile(removable);
    await waitForGroup('remove', true);
    await deleteFile(removable);
    await provider.removeFile(removable);
    await waitForGroup('remove', false);
    const css = vscode.Uri.joinPath(root, 'style.css');
    await vscode.workspace.fs.writeFile(css, Buffer.from('  body { color: red; }\r\n'));
    const document = await vscode.workspace.openTextDocument(css);
    const editor = await vscode.window.showTextDocument(document);
    editor.selection = new vscode.Selection(0, 8, 0, 8);
    await insertAnnotation(editor, 'Style > Theme', 'Colors');
    assert.strictEqual(document.getText(), '  /* @group Style > Theme: Colors */\r\n  body { color: red; }\r\n');
    await editAnnotations(document, renameEdits(document, 'style', 'appearance'));
    assert.ok(document.getText().includes('@group appearance > theme:'));
    await provider.processFileOnSave(document);
    await waitForGroup('appearance > theme', true);
    await removeAnnotations(document);
    assert.strictEqual(document.getText(), '  body { color: red; }\r\n');
    await provider.processFileOnSave(document);
    await waitForGroup('appearance > theme', false);

    const js = await vscode.workspace.openTextDocument({content: '// @group auth > login: first\n// @group auth > login: EOF', language: 'javascript'});
    await editAnnotations(js, renameEdits(js, 'auth', 'security'));
    assert.deepStrictEqual(parseAnnotations(js.getText(), 'javascript').map(a => a.name), ['security > login', 'security > login']);

    const pythonSource = 'total = 1 + \\\n    2\n';
    const pythonDocument = await vscode.workspace.openTextDocument({content: pythonSource, language: 'python'});
    const pythonEditor = await vscode.window.showTextDocument(pythonDocument);
    pythonEditor.selection = new vscode.Selection(1, 0, 1, 0);
    await assert.rejects(insertAnnotation(pythonEditor, 'calculation', 'Total'), /line continuation/);
    assert.strictEqual(pythonDocument.getText(), pythonSource);

    const sqlLiteral = 'SELECT $body$\n-- @group billing: literal data\n$body$;\n';
    const sqlDocument = await vscode.workspace.openTextDocument({
        content: sqlLiteral + '-- @group billing: indexed\nSELECT 1;\n', language: 'sql'
    });
    await editAnnotations(sqlDocument, renameEdits(sqlDocument, 'billing', 'queries'));
    assert.strictEqual(sqlDocument.getText(), sqlLiteral + '-- @group queries: indexed\nSELECT 1;\n');
    assert.strictEqual(await removeAnnotations(sqlDocument), 1);
    assert.strictEqual(sqlDocument.getText(), sqlLiteral + 'SELECT 1;\n');
    const sqlEditor = await vscode.window.showTextDocument(sqlDocument);
    sqlEditor.selection = new vscode.Selection(1, 0, 1, 0);
    await assert.rejects(insertAnnotation(sqlEditor, 'query', 'Literal'), /inside a string/);
    await assert.rejects(insertAnnotation(sqlEditor, 'query', 'Mention $body$ -- @group nested: marker'), /inside a string/);
    assert.strictEqual(sqlDocument.getText(), sqlLiteral + 'SELECT 1;\n');

    const code = 'function run() {}';
    const aiDocument = await vscode.workspace.openTextDocument({content: code, language: 'javascript'});
    const plan = validateSuggestions(JSON.stringify({annotations: [{line: 1, anchor: code, name: 'run', description: 'entry'}]}), code, 'javascript', 'test.js');
    const version = aiDocument.version;
    const userEdit = new vscode.WorkspaceEdit();
    userEdit.insert(aiDocument.uri, new vscode.Position(0, 0), '// User edit\n');
    assert.ok(await vscode.workspace.applyEdit(userEdit));
    await assert.rejects(applyGeneration(aiDocument, plan, version), /changed/);
    const cancelled = new vscode.CancellationTokenSource();
    cancelled.cancel();
    await assert.rejects(applyGeneration(aiDocument, plan, aiDocument.version, cancelled.token));
    cancelled.dispose();

    const settings = vscode.Uri.joinPath(root, '.groupcode', 'settings.json');
    await vscode.workspace.fs.writeFile(settings, Buffer.from('{"autoScan":true,"custom":"preserve"}'));
    await vscode.commands.executeCommand('groupCode.rescanWorkspace');
    await provider.saveGroups(undefined, true);
    assert.strictEqual(Buffer.from(await vscode.workspace.fs.readFile(settings)).toString(), '{"autoScan":true,"custom":"preserve"}');
    assert.ok(await document.save());
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    console.log('Extension-host checks passed: packaged activation, commands/tool, startup indexing, bookmark rescan and navigation, incremental lifecycle, CSS add/remove, EOF hierarchy rename, Python continuation and SQL literal safety, stale/cancelled AI, settings preservation.');
}
