import { createHash } from 'crypto';
import * as vscode from 'vscode';
import { CodeGroup } from '../groupDefinition';

type BookmarkLocation = Pick<CodeGroup, 'lineNumbers' | 'anchor' | 'before' | 'after' | 'symbol' | 'fingerprint'>;
type BookmarkAnchor = BookmarkLocation & { anchor: string };

interface Declaration {
    name: string;
    line: number;
}

async function declarations(document: vscode.TextDocument): Promise<Declaration[]> {
    type Symbol = vscode.DocumentSymbol | vscode.SymbolInformation;
    let symbols: Symbol[] | undefined;
    try {
        symbols = await vscode.commands.executeCommand<Symbol[]>('vscode.executeDocumentSymbolProvider', document.uri);
    } catch {
        // Some languages and extension hosts do not provide a symbol outline.
        return [];
    }
    const result: Declaration[] = [];
    function visit(entry: Symbol, parent: string): void {
        if ('selectionRange' in entry) {
            const name = parent ? parent + '.' + entry.name : entry.name;
            result.push({ name, line: entry.selectionRange.start.line });
            for (const child of entry.children) { visit(child, name); }
        } else if (entry.location.uri.toString() === document.uri.toString()) {
            const name = entry.containerName ? entry.containerName + '.' + entry.name : entry.name;
            result.push({ name, line: entry.location.range.start.line });
        }
    }
    for (const symbol of symbols || []) { visit(symbol, ''); }
    return result;
}

function textAt(document: vscode.TextDocument, line: number): string | undefined {
    if (line < 0 || line >= document.lineCount) { return undefined; }
    return document.lineAt(line).text.trim() || undefined;
}

function fingerprint(document: vscode.TextDocument): string {
    return createHash('sha256').update(document.getText()).digest('hex');
}

// Multiple bookmarks in one document share an outline and exact-text lookups.
function lineResolver(document: vscode.TextDocument, outline: Declaration[], version: number) {
    const textMatches = new Map<string, number[]>();
    let currentFingerprint: string | undefined;
    return (group: BookmarkLocation): number | undefined => {
        if (document.version !== version) { return undefined; }
        let symbolLines: Set<number> | undefined;
        if (group.symbol && outline.length) {
            symbolLines = new Set(outline.filter(entry => entry.name === group.symbol).map(entry => entry.line));
            if (symbolLines.size === 0) { return undefined; }
            if (symbolLines.size === 1) { return [...symbolLines][0]; }
        }

        const anchor = group.anchor?.trim();
        if (!anchor) { return undefined; }
        let candidates = textMatches.get(anchor);
        if (!candidates) {
            candidates = [];
            for (let line = 0; line < document.lineCount; line++) {
                if (textAt(document, line) === anchor) { candidates.push(line); }
            }
            textMatches.set(anchor, candidates);
        }
        if (symbolLines) { candidates = candidates.filter(line => symbolLines!.has(line)); }
        if (candidates.length <= 1) { return candidates[0]; }
        const before = group.before?.trim();
        const after = group.after?.trim();
        const matches = candidates.filter(line =>
            (!before || before === textAt(document, line - 1)) && (!after || after === textAt(document, line + 1)));
        if (matches.length === 1) { return matches[0]; }

        // Identical blocks can safely use their saved positions only in the exact captured file.
        const hint = group.lineNumbers[0] - 1;
        if (group.fingerprint && matches.includes(hint)) {
            currentFingerprint ??= fingerprint(document);
            if (currentFingerprint === group.fingerprint) { return hint; }
        }
        return undefined;
    };
}

export async function prepareBookmarkPlacement(document: vscode.TextDocument, line: number) {
    const anchor = Number.isInteger(line) && textAt(document, line);
    if (!anchor) { throw new Error('Select a nonblank source line for the bookmark.'); }
    const version = document.version;
    const outline = await declarations(document);
    const onLine = outline.filter(entry => entry.line === line);
    if (document.version !== version) { throw new Error('The source changed. Select the bookmark location again.'); }
    const location: BookmarkAnchor = {
        lineNumbers: [line + 1],
        anchor,
        before: textAt(document, line - 1),
        after: textAt(document, line + 1),
        symbol: onLine.length === 1 ? onLine[0].name : undefined,
        fingerprint: undefined
    };
    const resolve = lineResolver(document, outline, version);
    if (resolve(location) === undefined) {
        location.fingerprint = fingerprint(document);
    }
    return { location, resolve };
}

export async function captureBookmarkAnchor(document: vscode.TextDocument, line: number): Promise<BookmarkAnchor> {
    return (await prepareBookmarkPlacement(document, line)).location;
}

export async function prepareBookmarkResolver(document: vscode.TextDocument, includeSymbols: boolean):
    Promise<(group: CodeGroup) => number | undefined> {
    const version = document.version;
    const outline = includeSymbols ? await declarations(document) : [];
    return lineResolver(document, outline, version);
}

export async function resolveBookmarkLine(group: CodeGroup, document: vscode.TextDocument): Promise<number | undefined> {
    const resolve = await prepareBookmarkResolver(document, Boolean(group.symbol));
    return resolve(group);
}
