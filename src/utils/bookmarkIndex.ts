import * as vscode from 'vscode';
import * as path from 'path';
import { CodeGroup } from '../groupDefinition';
import { BookmarkEdit, loadCodeGroups, saveCodeGroups } from './fileUtils';
import { normalizeGroupName } from './languageRegistry';

/** Persisted paths are local to the workspace extension host, including in an SSH/Container window. */
export function workspaceFolderForPath(file: string): vscode.WorkspaceFolder | undefined {
    const direct = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file));
    if (direct) { return direct; }
    let owner: vscode.WorkspaceFolder | undefined;
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
        const relative = path.relative(folder.uri.fsPath, file);
        if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) { continue; }
        if (!owner || folder.uri.fsPath.length > owner.uri.fsPath.length) { owner = folder; }
    }
    return owner;
}

// Each root owns its bookmark IDs. Comment snapshots, explicit bookmark edits and
// file-watcher reloads share one queue because they access the same JSON file.
export class BookmarkIndex {
    private roots = new Map<string, { signature: string; entries: Map<string, CodeGroup> }>();
    private pending = new Map<string, Promise<void>>();

    constructor(private comments: (folder: string) => Map<string, CodeGroup[]>, private changed: () => void) {}

    *groups(): IterableIterator<CodeGroup> {
        for (const root of this.roots.values()) { yield* root.entries.values(); }
    }

    get(group: CodeGroup): CodeGroup | undefined {
        const root = workspaceFolderForPath(group.filePath);
        return root && group.id ? this.roots.get(path.normalize(root.uri.fsPath))?.entries.get(group.id) : undefined;
    }

    prune(): void {
        const active = new Set(vscode.workspace.workspaceFolders?.map(root => path.normalize(root.uri.fsPath)));
        for (const key of this.roots.keys()) {
            if (!active.has(key)) { this.roots.delete(key); }
        }
    }

    replace(folder: string, bookmarks: CodeGroup[]): void {
        const key = path.normalize(folder);
        const owned = bookmarks.filter(bookmark => {
            const root = workspaceFolderForPath(bookmark.filePath);
            return bookmark.id && root && path.relative(root.uri.fsPath, folder) === '';
        });
        const previous = this.roots.get(key);
        // Compare only persisted data. Tree favorites and navigation status are ephemeral.
        const signature = JSON.stringify(owned, ['id', 'filePath', 'functionality', 'description', 'lineNumbers',
            'symbol', 'anchor', 'before', 'after', 'fingerprint']);
        if (previous?.signature === signature || (!previous && !owned.length)) { return; }
        const entries = new Map<string, CodeGroup>();
        for (const bookmark of owned) {
            entries.set(bookmark.id!, { ...bookmark, functionality: normalizeGroupName(bookmark.functionality) });
        }
        this.roots.set(key, { signature, entries });
        this.changed();
    }

    private enqueue(folder: string, action: () => Promise<void>): Promise<void> {
        const key = path.normalize(folder);
        const result = (this.pending.get(key) ?? Promise.resolve()).then(action);
        const settled = result.catch(() => undefined);
        this.pending.set(key, settled);
        void settled.then(() => { if (this.pending.get(key) === settled) { this.pending.delete(key); } });
        return result;
    }

    reload(folder: string): Promise<void> {
        return this.enqueue(folder, async () => {
            const saved = await loadCodeGroups(folder, true);
            const bookmarks: CodeGroup[] = [];
            saved?.forEach(groups => {
                for (const group of groups) { if (group.source === 'bookmark') { bookmarks.push(group); } }
            });
            this.replace(folder, bookmarks);
        });
    }

    save(folder: string, edit?: BookmarkEdit): Promise<void> {
        return this.enqueue(folder, async () => {
            const bookmarks = await saveCodeGroups(folder, this.comments(folder), edit);
            this.replace(folder, bookmarks);
        });
    }
}
