import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { CodeGroup } from '../groupDefinition';
import { enrichWithHierarchy, parseHierarchy } from './hierarchyUtils';
import { logger } from './logger';
import { fileType, languageConfig } from './languageRegistry';

// @group Types > Functionalities: Type definitions for the functionalities index structure
export interface FunctionalityMetadata {
    level: number;
    parent: string | null;
    children: string[];
    groupCount: number;
    fileTypes: string[];
}

export interface FunctionalitiesData {
    version: string;
    totalFunctionalities: number;
    functionalities: { [funcPath: string]: FunctionalityMetadata };
}

// @group FileSystem > Preferences > Paths: Get user preferences directory path in user profile for GroupCode across platforms
/**
 * Get the user preferences directory for GroupCode
 * This is stored in the OS user profile, not in the workspace
 * Location: ~/.groupcode/ on Unix/Mac, %USERPROFILE%\.groupcode on Windows
 */
let storageDirectory: string | undefined;
export function configureStorage(uri: vscode.Uri): void { storageDirectory = uri.fsPath; }
export function getUserPrefsBaseDir(): string { return storageDirectory || path.join(os.homedir(), '.groupcode'); }


// @group Utilities > Hashing > Workspace: Generate a consistent workspace identifier hash from its path
/**
 * Generate a workspace identifier (hash) from workspace path
 * This allows us to have separate preferences per project
 */
function getWorkspaceHash(workspacePath: string): string {
    // Normalize path to ensure consistent hashing across platforms
    const normalizedPath = workspacePath.replace(/\\/g, '/').toLowerCase();
    const hash = crypto.createHash('md5').update(normalizedPath).digest('hex');
    return hash.substring(0, 16); // Use first 16 chars for readability
}

// @group FileSystem > Preferences > Paths: Get the preferences directory for a specific workspace using its hash
/**
 * Get the user preferences directory for a specific workspace
 * @param workspacePath The workspace path
 * @returns Path like ~/.groupcode/<workspace-hash>/
 */
function getUserPrefsDir(workspacePath: string): string {
    const baseDir = getUserPrefsBaseDir();
    const workspaceHash = getWorkspaceHash(workspacePath);
    return path.join(baseDir, workspaceHash);
}

// @group FileSystem > Preferences > Management: Ensure user preferences directory exists, creating it if necessary
/**
 * Ensure the user preferences directory exists
 */
async function ensureUserPrefsDir(workspacePath: string): Promise<string> {
    const userPrefsDir = getUserPrefsDir(workspacePath);

    try {
        await fs.promises.mkdir(userPrefsDir, { recursive: true });
        logger.info(`Ensured user prefs directory exists: ${userPrefsDir}`);
    } catch (error) {
        logger.error('Error creating user prefs directory:', error);
        throw error;
    }

    return userPrefsDir;
}

// @group UserData > Favorites > Persistence: Save user favorites map to user profile favorites.json file
/**
 * Save user favorites to the user profile directory
 * @param workspacePath The workspace path
 * @param favorites Map of "filePath::functionality" to boolean (true = favorite)
 */
export async function saveUserFavorites(workspacePath: string, favorites: Map<string, boolean>): Promise<void> {
    try {
        const userPrefsDir = await ensureUserPrefsDir(workspacePath);
        const favoritesPath = path.join(userPrefsDir, 'favorites.json');

        // Convert Map to object for JSON serialization
        const favoritesObj: { [key: string]: boolean } = {};
        favorites.forEach((value, key) => {
            if (value === true) { // Only save true values
                favoritesObj[key] = value;
            }
        });

        await writeFile(favoritesPath, JSON.stringify(favoritesObj, null, 2));
        logger.info(`Saved ${favorites.size} favorites to ${favoritesPath}`);
    } catch (error) {
        logger.error('Error saving user favorites:', error);
        throw error;
    }
}

// @group UserData > Favorites > Persistence: Load user favorites from user profile favorites.json into a Map
/**
 * Load user favorites from the user profile directory
 * @param workspacePath The workspace path
 * @returns Map of "filePath::functionality" to boolean (true = favorite)
 */
export async function loadUserFavorites(workspacePath: string): Promise<Map<string, boolean>> {
    const favorites = new Map<string, boolean>();

    try {
        const userPrefsDir = getUserPrefsDir(workspacePath);
        const favoritesPath = path.join(userPrefsDir, 'favorites.json');

        try {
            const content = await readPreference(workspacePath, 'favorites.json');
            const favoritesObj = JSON.parse(content);

            // Convert object to Map
            Object.entries(favoritesObj).forEach(([key, value]) => {
                if (value === true) {
                    favorites.set(key, true);
                }
            });

            logger.info(`Loaded ${favorites.size} favorites from ${favoritesPath}`);
        } catch (error) {
            // File doesn't exist yet, return empty map
            logger.info('No favorites file found, starting with empty favorites');
        }
    } catch (error) {
        logger.error('Error loading user favorites:', error);
    }

    return favorites;
}

// @group Utilities > LineRanges > Conversion: Convert array of line numbers to compact range string representation
/**
 * Converts an array of line numbers to a compact range string
 * Example: [8,9,10,11,15,16,17,18] -> "8-11,15-18"
 */
function lineNumbersToRanges(lineNumbers: number[]): string {
    if (!lineNumbers || lineNumbers.length === 0) {
        return '';
    }

    // Sort the numbers first
    const sorted = [...lineNumbers].sort((a, b) => a - b);
    const ranges: string[] = [];
    
    let start = sorted[0];
    let end = sorted[0];
    
    for (let i = 1; i <= sorted.length; i++) {
        if (i < sorted.length && sorted[i] === end + 1) {
            // Continue the current range
            end = sorted[i];
        } else {
            // End the current range and start a new one
            if (start === end) {
                ranges.push(String(start));
            } else {
                ranges.push(`${start}-${end}`);
            }
            
            if (i < sorted.length) {
                start = sorted[i];
                end = sorted[i];
            }
        }
    }
    
    return ranges.join(',');
}

// @group Utilities > LineRanges > Conversion: Convert compact range string back to array of line numbers
/**
 * Converts a compact range string back to an array of line numbers
 * Example: "8-11,15-18" -> [8,9,10,11,15,16,17,18]
 */
export function rangesToLineNumbers(rangeString: string): number[] {
    if (!rangeString || typeof rangeString !== 'string') {
        return [];
    }

    const lineNumbers: number[] = [];
    const ranges = rangeString.split(',');
    
    for (const range of ranges) {
        const trimmed = range.trim();
        if (trimmed.includes('-')) {
            // It's a range like "8-11"
            const parts = trimmed.split('-');
            if (parts.length !== 2) {
                continue;
            }
            const start = parseInt(parts[0], 10);
            const end = parseInt(parts[1], 10);

            if (!isNaN(start) && !isNaN(end) && start > 0 && end >= start) {
                for (let i = start; i <= end; i++) {
                    lineNumbers.push(i);
                }
            }
        } else {
            // It's a single number
            const num = parseInt(trimmed, 10);
            if (!isNaN(num) && num > 0) {
                lineNumbers.push(num);
            }
        }
    }
    
    return lineNumbers;
}

// @group FileSystem > IO > FileReadWrite: Promise-based file read helper
export function readFile(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        fs.readFile(filePath, 'utf8', (err, data) => {
            if (err) {
                return reject(err);
            }
            resolve(data);
        });
    });
}

// @group FileSystem > IO > FileReadWrite: Promise-based file write helper
export async function writeFile(filePath: string, data: string): Promise<void> {
    const temporary = `${filePath}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    try {
        await fs.promises.writeFile(temporary, data, 'utf8');
        await fs.promises.rename(temporary, filePath);
    } finally { await fs.promises.unlink(temporary).catch(() => undefined); }
}

// @group Utilities > FileInfo > Parsing: Determine file extension/type from file path safely
export function getFileType(filePath: string | undefined): string {
    return fileType(filePath || '');
}

// @group Utilities > FileInfo > Parsing: Extract filename from path with robust validation and fallbacks
export function getFileName(filePath: string | undefined | null): string {
    // Early check for invalid inputs
    if (filePath === undefined || filePath === null || filePath === '') {
        logger.warn("Received undefined or empty filePath in getFileName()");
        return 'Unknown file';
    }
    
    try {
        // Extra safeguard against non-string values
        if (typeof filePath !== 'string') {
            logger.warn(`getFileName received non-string filePath: ${typeof filePath}`);
            return 'Unknown file';
        }
        
        // Use a completely different approach - extract the last segment after the last slash or backslash
        let lastSlashIndex = filePath.lastIndexOf('/');
        if (lastSlashIndex === -1) {
            // Try with backslash instead
            lastSlashIndex = filePath.lastIndexOf('\\');
        }
        
        if (lastSlashIndex !== -1 && lastSlashIndex < filePath.length - 1) {
            return filePath.substring(lastSlashIndex + 1);
        }
        
        // If no slash found, return the whole path as the filename
        return filePath || 'Unknown file';
    } catch (error) {
        logger.error(`Error extracting filename from ${filePath}:`, error);
        return 'Unknown file';
    }
}

// @group FileTypes > Supported: Centralized list of supported file extensions for scanning and indexing
// Centralized list of supported file extensions
const supportedTypes = [
    // JavaScript/TypeScript
    'js', 'jsx', 'ts', 'tsx', 'd.ts',
    // HTML/XML
    'html', 'htm', 'xml', 'svg', 'vue',
    // CSS
    'css', 'scss', 'less',
    // Python
    'py', 'python', 'ipynb',
    // C-family
    'cs', 'csharp', 'c', 'cpp', 'h', 'hpp', 'm', 'mm',
    // Go
    'go',
    // Ruby
    'rb', 'ruby',
    // PHP
    'php',
    // Java and JVM languages
    'java', 'kt', 'kts', 'scala', 'groovy', 'gvy', 'gy', 'gsh',
    // Shell scripts
    'sh', 'bash', 'ps1', 'psm1', 'psd1',
    // SQL
    'sql',
    // Rust
    'rs',
    // Swift
    'swift',
    // Dart
    'dart',
    // Haskell
    'hs', 'lhs',
    // Lua
    'lua',
    // R
    'r',
    // VB
    'vbs', 'vb',
    // F#
    'fs', 'fsx', 'fsi',
    // Perl
    'pl', 'pm', 't', 'pod',
    // Clojure
    'clj', 'cljs', 'cljc', 'edn',
    // Erlang
    'erl', 'hrl',
    // Julia
    'jl',
    // D
    'd',
    // Crystal
    'cr',
    // COBOL
    'cob', 'cbl', 'cpy',
    // Fortran
    'f', 'for', 'f90', 'f95', 'f03', 'f08',
    // Assembly
    'asm', 's',
    // YAML
    'yml', 'yaml',
    // JSON with comments
    'jsonc',
    // Elm
    'elm',
    // Docker
    'dockerfile',
    // Elixir
    'ex', 'exs',
    // CoffeeScript
    'coffee', 'litcoffee',
    // Protocol Buffers
    'proto',
    // TCL
    'tcl'
];

// @group FileTypes > Helpers > Retrieval: Return array copy of supported file extensions
/**
 * Get all supported file extensions as an array
 */
export function getSupportedExtensions(): string[] {
    return [...new Set([...supportedTypes, ...languageConfig.languages.flatMap(language => language.fileTypes), 'makefile'])];
}

// @group FileTypes > Helpers > Patterns: Generate a glob pattern matching all supported file types
/**
 * Get a glob pattern for all supported file types
 */
export function getSupportedFilesGlobPattern(): string {
    return `**/{*.{${getSupportedExtensions().join(',')}},Dockerfile,Dockerfile.*,Makefile,GNUmakefile}`;
}

// @group FileTypes > Helpers > Validation: Check if file type string is among supported extensions
export function isSupportedFileType(fileType: string): boolean {
    if (!fileType) {
        return false;
    }
    
    return getSupportedExtensions().includes(fileType.toLowerCase());
}

// @group Workspace > GroupCode > Management: Ensure .groupcode directory exists in the workspace
/**
 * Ensures that the .groupcode directory exists in the workspace
 */
export async function ensureGroupCodeDir(workspacePath: string): Promise<string> {
    if (!workspacePath || typeof workspacePath !== 'string') {
        throw new Error("Invalid workspace path");
    }
    
    const groupCodeDir = path.join(workspacePath, '.groupcode');
    
    try {
        // Check if directory exists
        try {
            await fs.promises.access(groupCodeDir);
        } catch {
            // Directory doesn't exist, create it
            await fs.promises.mkdir(groupCodeDir, { recursive: true });
            logger.info(`Created .groupcode directory at ${groupCodeDir}`);
        }
    } catch (error) {
        logger.error(`Error with .groupcode directory: ${error}`);
        throw error;
    }
    
    return groupCodeDir;
}

type StoredGroup = Pick<CodeGroup, 'functionality' | 'description' | 'filePath' | 'source' | 'id' | 'anchor' | 'symbol' | 'before' | 'after' | 'fingerprint'> & {
    lineNumbers?: string | number[];
};

function isStoredGroup(value: unknown): value is StoredGroup {
    if (!value || typeof value !== 'object') { return false; }
    const group = value as Record<string, unknown>;
    return typeof group.functionality === 'string' && !!group.functionality &&
        typeof group.filePath === 'string' && !!group.filePath &&
        (group.description === undefined || typeof group.description === 'string') &&
        (group.lineNumbers === undefined || typeof group.lineNumbers === 'string' || Array.isArray(group.lineNumbers));
}

async function readGroupFile(filePath: string): Promise<string | null> {
    try { return await readFile(filePath); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') { return null; }
        throw error;
    }
}

function parseGroupFile(contents: string): Map<string, StoredGroup[]> {
    const value: unknown = JSON.parse(contents);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Expected codegroups.json to contain groups by file type.');
    }
    const fileTypes = new Map<string, StoredGroup[]>();
    const bookmarkIds = new Set<string>();
    for (const [type, entries] of Object.entries(value)) {
        if (!Array.isArray(entries)) { throw new Error(`Expected an array for "${type}" in codegroups.json.`); }
        const groups: StoredGroup[] = [];
        for (const entry of entries) {
            if (entry?.source === 'bookmark') {
                if (!isStoredGroup(entry) || (['id', 'symbol', 'anchor', 'before', 'after', 'fingerprint'] as const).some(key =>
                    entry[key] !== undefined && typeof entry[key] !== 'string')) {
                    throw new Error(`Invalid bookmark in "${type}" in codegroups.json.`);
                }
                // Give hand-authored entries repeatable identities until their first save persists the ID.
                if (!entry.id) {
                    const identity = [entry.filePath, entry.functionality, entry.symbol, entry.anchor, entry.before, entry.after, entry.lineNumbers];
                    entry.id = crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
                }
                if (bookmarkIds.has(entry.id)) { throw new Error(`Duplicate bookmark ID "${entry.id}" in codegroups.json.`); }
                bookmarkIds.add(entry.id);
            }
            if (isStoredGroup(entry)) { groups.push(entry); }
        }
        fileTypes.set(type, groups);
    }
    return fileTypes;
}

function fromStoredGroup(workspacePath: string, stored: StoredGroup): CodeGroup {
    const group: CodeGroup = {
        functionality: stored.functionality,
        description: stored.description,
        filePath: path.resolve(workspacePath, stored.filePath),
        lineNumbers: typeof stored.lineNumbers === 'string' ? rangesToLineNumbers(stored.lineNumbers) :
            (stored.lineNumbers || []).filter(line => typeof line === 'number'),
        isFavorite: false
    };
    if (stored.source === 'bookmark') {
        const { source, id, anchor, symbol, before, after, fingerprint } = stored;
        Object.assign(group, { source, id, anchor, symbol, before, after, fingerprint });
    }
    return group.functionality.includes('>') ? enrichWithHierarchy(group) : group;
}

function toStoredGroup(workspacePath: string, group: CodeGroup): StoredGroup {
    const stored: StoredGroup = {
        functionality: group.functionality,
        description: group.description,
        filePath: path.relative(workspacePath, group.filePath).split(path.sep).join('/'),
        lineNumbers: lineNumbersToRanges(group.lineNumbers)
    };
    if (group.source === 'bookmark') {
        const { source, id, anchor, symbol, before, after, fingerprint } = group;
        Object.assign(stored, { source, id, anchor, symbol, before, after, fingerprint });
    }
    return stored;
}

type BookmarkChanges = ReadonlyMap<string, CodeGroup | null>;
export type BookmarkEdit = (current: ReadonlyMap<string, CodeGroup>) => BookmarkChanges;

// Publishing a nonempty directory by rename elects exactly one writer. Each owner gets a unique
// marker, so competing recoveries cannot delete a successor's marker. Empty directories are free.
async function releaseGroupLock(directory: string, marker?: string): Promise<void> {
    if (marker) {
        await fs.promises.unlink(path.join(directory, marker)).catch(error => {
            if (error.code !== 'ENOENT') { throw error; }
        });
    }
    await fs.promises.rmdir(directory).catch(error => {
        if (!['EEXIST', 'ENOTEMPTY', 'ENOENT'].includes(error.code)) { throw error; }
    });
}

async function acquireGroupLock(index: string): Promise<() => Promise<void>> {
    const lock = index + '.lock';
    const prepared = await fs.promises.mkdtemp(lock + '-');
    const host = crypto.createHash('sha256').update(os.hostname()).digest('hex').slice(0, 16);
    const marker = `${host}.${process.pid}.${crypto.randomUUID()}`;
    try {
        await fs.promises.writeFile(path.join(prepared, marker), '');
        const deadline = Date.now() + 5000;
        while (true) {
            try {
                await fs.promises.rename(prepared, lock);
                return () => releaseGroupLock(lock, marker);
            } catch (error) {
                if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code || '')) { throw error; }
            }

            const owners = await fs.promises.readdir(lock).catch((error): string[] => {
                if (error.code !== 'ENOENT') { throw error; }
                return [];
            });
            if (!owners.length) { await releaseGroupLock(lock); }
            for (const owner of owners) {
                const [machine, pid] = owner.split('.');
                if (machine !== host || !/^[1-9]\d*$/.test(pid)) { continue; }
                try { process.kill(Number(pid), 0); }
                catch (error) {
                    if ((error as NodeJS.ErrnoException).code === 'ESRCH') { await releaseGroupLock(lock, owner); }
                }
            }
            if (Date.now() >= deadline) { throw new Error(`Another writer holds ${lock}. Retry saving the bookmarks.`); }
            await new Promise(resolve => setTimeout(resolve, 30));
        }
    } catch (error) {
        await fs.promises.rm(prepared, { recursive: true, force: true });
        throw error;
    }
}

// @group Workspace > GroupCode > Persistence: Serialize and save code groups and functionalities metadata
/**
 * Saves code groups to a JSON file in the .groupcode directory
 */
export async function saveCodeGroups(
    workspacePath: string,
    fileTypeGroups: Map<string, CodeGroup[]>,
    edits?: BookmarkChanges | BookmarkEdit
): Promise<CodeGroup[]> {
    if (!workspacePath || typeof workspacePath !== 'string') {
        throw new Error("Invalid workspace path");
    }

    const groupCodeDir = await ensureGroupCodeDir(workspacePath);
    const groupsFilePath = path.join(groupCodeDir, 'codegroups.json');
    const release = await acquireGroupLock(groupsFilePath);
    try {
        const previous = await readGroupFile(groupsFilePath);
        const existing = previous === null ? new Map<string, StoredGroup[]>() : parseGroupFile(previous);
        const current = new Map<string, CodeGroup>();
        if (typeof edits === 'function') {
            for (const groups of existing.values()) {
                for (const group of groups) {
                    if (group.source === 'bookmark') { current.set(group.id!, fromStoredGroup(workspacePath, group)); }
                }
            }
        }
        const bookmarkChanges: BookmarkChanges = typeof edits === 'function' ? edits(current) : edits ?? new Map();
        if (typeof edits === 'function' && !bookmarkChanges.size) { return [...current.values()]; }
        // Only comment entries are disposable. Merge intentional bookmark changes onto the latest file.
        const stored = new Map<string, StoredGroup[]>();
        if (edits && previous !== null) {
            for (const [type, groups] of existing) {
                const comments = groups.filter(group => group.source !== 'bookmark');
                if (comments.length) { stored.set(type, comments); }
            }
        } else {
            for (const [type, groups] of fileTypeGroups) {
                const comments = groups.filter(group => group?.functionality && group.filePath && group.source !== 'bookmark');
                if (type && comments.length) { stored.set(type, comments.map(group => toStoredGroup(workspacePath, group))); }
            }
        }

        const appendBookmark = (type: string, entry: StoredGroup) => {
            let bucket = stored.get(type);
            if (!bucket) { bucket = []; stored.set(type, bucket); }
            bucket.push(entry);
        };
        for (const [type, entries] of existing) {
            for (const entry of entries) {
                if (entry.source === 'bookmark' && !bookmarkChanges.has(entry.id!)) {
                    appendBookmark(type, entry);
                }
            }
        }
        for (const [id, group] of bookmarkChanges) {
            if (group) {
                if (group.source !== 'bookmark' || !id || id !== group.id) { throw new Error('Invalid bookmark change.'); }
                appendBookmark(getFileType(group.filePath) || 'plaintext', toStoredGroup(workspacePath, group));
            }
        }

        const contents = JSON.stringify(Object.fromEntries(stored), null, 2);
        if (contents !== previous) { await writeFile(groupsFilePath, contents); }

        // Save functionalities index with hierarchical structure
        const functionalitiesMap = new Map<string, {
            fullPath: string;
            level: number;
            parent: string | null;
            children: string[];
            groupCount: number;
            fileTypes: Set<string>;
        }>();
        
        // Build functionality metadata
        stored.forEach((groups, fileType) => {
            if (Array.isArray(groups)) {
                groups.forEach(group => {
                    if (group?.functionality) {
                        const enriched = parseHierarchy(group.functionality);
                        const funcLower = group.functionality.toLowerCase();
                        
                        if (!functionalitiesMap.has(funcLower)) {
                            functionalitiesMap.set(funcLower, {
                                fullPath: group.functionality,
                                level: enriched.level || 1,
                                parent: enriched.parent || null,
                                children: [],
                                groupCount: 0,
                                fileTypes: new Set<string>()
                            });
                        }
                        
                        const metadata = functionalitiesMap.get(funcLower)!;
                        metadata.groupCount++;
                        metadata.fileTypes.add(fileType);
                        
                        // Add parent paths if hierarchical
                        if (enriched.hierarchyPath && enriched.hierarchyPath.length > 1) {
                            for (let i = 0; i < enriched.hierarchyPath.length - 1; i++) {
                                const parentPath = enriched.hierarchyPath.slice(0, i + 1).join(' > ').toLowerCase();
                                const parentFullPath = enriched.hierarchyPath.slice(0, i + 1).join(' > ');
                                
                                if (!functionalitiesMap.has(parentPath)) {
                                    functionalitiesMap.set(parentPath, {
                                        fullPath: parentFullPath,
                                        level: i + 1,
                                        parent: i > 0 ? enriched.hierarchyPath.slice(0, i).join(' > ') : null,
                                        children: [],
                                        groupCount: 0,
                                        fileTypes: new Set<string>()
                                    });
                                }
                            }
                        }
                    }
                });
            }
        });
        
        // Build parent-child relationships
        functionalitiesMap.forEach((metadata, key) => {
            if (metadata.parent) {
                const parentKey = metadata.parent.toLowerCase();
                const parentMetadata = functionalitiesMap.get(parentKey);
                if (parentMetadata && !parentMetadata.children.includes(metadata.fullPath)) {
                    parentMetadata.children.push(metadata.fullPath);
                }
            }
        });
        
        // Convert to serializable format
        const functionalitiesData: FunctionalitiesData = {
            version: "1.3.0",
            totalFunctionalities: functionalitiesMap.size,
            functionalities: Object.create(null)
        };
        
        functionalitiesMap.forEach((metadata, key) => {
            functionalitiesData.functionalities[metadata.fullPath] = {
                level: metadata.level,
                parent: metadata.parent,
                children: metadata.children.sort(),
                groupCount: metadata.groupCount,
                fileTypes: Array.from(metadata.fileTypes).sort()
            };
        });
        
        const functionalitiesFilePath = path.join(groupCodeDir, 'functionalities.json');
        await writeFile(
            functionalitiesFilePath, 
            JSON.stringify(functionalitiesData, null, 2)
        );
        const bookmarks: CodeGroup[] = [];
        for (const groups of stored.values()) {
            for (const group of groups) {
                if (group.source === 'bookmark') { bookmarks.push(fromStoredGroup(workspacePath, group)); }
            }
        }
        return bookmarks;
        
    } catch (error) {
        logger.error(`Error saving code groups: ${error}`);
        throw error;
    } finally {
        await release();
    }
}

// @group Workspace > GroupCode > Persistence: Load and deserialize code groups from .groupcode directory
/**
 * Loads code groups from the .groupcode directory
 */
export async function loadCodeGroups(workspacePath: string, strict = false): Promise<Map<string, CodeGroup[]> | null> {
    if (!workspacePath || typeof workspacePath !== 'string') { return null; }
    try {
        const contents = await readGroupFile(path.join(workspacePath, '.groupcode', 'codegroups.json'));
        if (contents === null) { return null; }
        const groups = new Map<string, CodeGroup[]>();
        for (const [type, entries] of parseGroupFile(contents)) {
            if (entries.length) { groups.set(type, entries.map(entry => fromStoredGroup(workspacePath, entry))); }
        }
        return groups;
    } catch (error) {
        logger.error(`Error loading code groups: ${error}`);
        if (strict) { throw error; }
        return null;
    }
}

// @group Hierarchy > Functionalities > Loading: Load functionalities metadata for suggestion and analysis
/**
 * Load functionalities metadata for intelligent suggestions
 */
export async function loadFunctionalities(workspacePath: string): Promise<FunctionalitiesData | null> {
    if (!workspacePath || typeof workspacePath !== 'string') {
        return null;
    }
    
    try {
        const groupCodeDir = await ensureGroupCodeDir(workspacePath);
        const functionalitiesFilePath = path.join(groupCodeDir, 'functionalities.json');
        
        try {
            await fs.promises.access(functionalitiesFilePath);
        } catch {
            return null;
        }
        
        const data = await readFile(functionalitiesFilePath);
        return JSON.parse(data);
    } catch (error) {
        logger.error(`Error loading functionalities: ${error}`);
        return null;
    }
}

// @group Hierarchy > Functionalities > Query: Get suggested child functionalities for a parent path
/**
 * Get suggested child functionalities for a parent path
 */
export function getSuggestedChildren(functionalitiesData: FunctionalitiesData, parentPath: string): string[] {
    if (!functionalitiesData || !functionalitiesData.functionalities) {
        return [];
    }
    
    const functionality = functionalitiesData.functionalities[parentPath];
    return functionality?.children || [];
}

// @group Hierarchy > Functionalities > Query: Retrieve all functionalities at a specified hierarchy level
/**
 * Get all functionalities at a specific level
 */
export function getFunctionalitiesByLevel(functionalitiesData: FunctionalitiesData, level: number): string[] {
    if (!functionalitiesData || !functionalitiesData.functionalities) {
        return [];
    }

    return Object.entries(functionalitiesData.functionalities)
        .filter(([_, data]) => data.level === level)
        .map(([funcPath, _]) => funcPath)
        .sort();
}

// @group Hierarchy > Functionalities > Query: Get top-level root functionalities (level 1)
 /**
 * Get top-level functionalities (root nodes)
 */
export function getRootFunctionalities(functionalitiesData: FunctionalitiesData): string[] {
    return getFunctionalitiesByLevel(functionalitiesData, 1);
}

// @group Hierarchy > Functionalities > Similarity: Find similar functionalities based on partial text similarity
/**
 * Get similar functionalities based on text similarity
 */
export function getSimilarFunctionalities(functionalitiesData: FunctionalitiesData, partial: string): string[] {
    if (!functionalitiesData || !functionalitiesData.functionalities) {
        return [];
    }
    
    const partialLower = partial.toLowerCase();
    const matches: Array<{ path: string; score: number }> = [];
    
    Object.keys(functionalitiesData.functionalities).forEach(path => {
        const pathLower = path.toLowerCase();
        let score = 0;
        
        // Exact match
        if (pathLower === partialLower) {
            score = 1000;
        }
        // Starts with
        else if (pathLower.startsWith(partialLower)) {
            score = 500;
        }
        // Contains
        else if (pathLower.includes(partialLower)) {
            score = 100;
        }
        // Word boundary match
        else if (pathLower.split(/[\s>]/).some(part => part.startsWith(partialLower))) {
            score = 200;
        }
        
        if (score > 0) {
            matches.push({ path, score });
        }
    });
    
    return matches
        .sort((a, b) => b.score - a.score)
        .map(m => m.path);
}

// @group Hierarchy > Functionalities > Stats: Retrieve statistics and metadata for a given functionality path
/**
 * Get functionality statistics
 */
export function getFunctionalityStats(functionalitiesData: FunctionalitiesData, path: string): FunctionalityMetadata | null {
    if (!functionalitiesData || !functionalitiesData.functionalities) {
        return null;
    }
    
    return functionalitiesData.functionalities[path] || null;
}

// @group Workspace > Folders > Access: Safely obtain workspace folder filesystem paths as normalized strings
/**
 * Get the workspace folder paths in a safe manner
 * Returns an empty array if no workspace folders are found
 */
export function getWorkspaceFolders(): string[] {
    try {
        if (!vscode.workspace.workspaceFolders || 
            !Array.isArray(vscode.workspace.workspaceFolders) || 
            vscode.workspace.workspaceFolders.length === 0) {
            logger.warn('No workspace folders found');
            return [];
        }
        
        const safeFolders = [];
        
        for (const folder of vscode.workspace.workspaceFolders) {
            try {
                if (!folder || !folder.uri || !folder.uri.fsPath) {
                    logger.warn('Invalid workspace folder encountered');
                    continue;
                }
                
                const path = folder.uri.fsPath;
                
                if (typeof path !== 'string') {
                    logger.warn(`Workspace folder path is not a string: ${typeof path}`);
                    continue;
                }
                
                // Safely convert backslashes to forward slashes
                const normalizedPath = path.replace ? path.replace(/\\/g, '/') : path;
                safeFolders.push(normalizedPath);
            } catch (innerError) {
                logger.error('Error processing workspace folder:', innerError);
                // Continue to the next folder
            }
        }
        
        return safeFolders;
    } catch (error) {
        logger.error('Error in getWorkspaceFolders:', error);
        return [];
    }
}

// @group Settings > GroupCode > Types: Interface defining persistent GroupCode settings used across workspace
/**
 * GroupCode settings interface
 */
export interface GroupCodeSettings {
    preferredModel?: string;
    autoScan: boolean;
    autoRefreshOnSave: boolean;
    showNotifications: boolean;
    maxSearchResults: number;
    maxFileSizeKB: number;
    additionalIgnorePatterns: string[];
}
export const defaultSettings: GroupCodeSettings = {
    autoScan: true, autoRefreshOnSave: true, showNotifications: true,
    maxSearchResults: 100, maxFileSizeKB: 500, additionalIgnorePatterns: [],
};
export function normalizeSettings(value: unknown): GroupCodeSettings {
    const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const bool = (key: string, fallback: boolean) => typeof input[key] === 'boolean' ? input[key] as boolean : fallback;
    const number = (key: string, fallback: number, max: number) => typeof input[key] === 'number' && Number.isFinite(input[key]) && (input[key] as number) > 0
        ? Math.min(max, Math.floor(input[key] as number)) : fallback;
    const preferredModel = typeof input.preferredModel === 'string' ? input.preferredModel.trim() : '';
    return {
        preferredModel: preferredModel && preferredModel !== 'auto' ? preferredModel : undefined,
        autoScan: bool('autoScan', true),
        autoRefreshOnSave: bool('autoRefreshOnSave', bool('autoScanOnSave', true)),
        showNotifications: bool('showNotifications', true),
        maxSearchResults: number('maxSearchResults', 100, 10000),
        maxFileSizeKB: number('maxFileSizeKB', 500, 100000),
        additionalIgnorePatterns: Array.isArray(input.additionalIgnorePatterns) ? input.additionalIgnorePatterns.filter((x): x is string => typeof x === 'string') : [],
    };
}
export async function loadGroupCodeSettings(workspacePath: string): Promise<GroupCodeSettings> {
    if (!workspacePath) { return normalizeSettings({}); }
    try { return normalizeSettings(JSON.parse(await fs.promises.readFile(path.join(workspacePath, '.groupcode', 'settings.json'), 'utf8'))); }
    catch { return normalizeSettings({}); }
}
export async function saveGroupCodeSettings(workspacePath: string, settings: Partial<GroupCodeSettings>): Promise<void> {
    if (!workspacePath) { throw new Error('Invalid workspace path'); }
    const directory = await ensureGroupCodeDir(workspacePath);
    const settingsPath = path.join(directory, 'settings.json');
    let existing: Record<string, unknown> = {};
    try { existing = JSON.parse(await fs.promises.readFile(settingsPath, 'utf8')); } catch { /* New settings file. */ }
    const merged = { ...existing, ...settings };
    await writeFile(settingsPath, JSON.stringify({ ...merged, ...normalizeSettings(merged) }, null, 2));
}

// @group Settings > GroupCode > Convenience: Retrieve preferred model ID from GroupCode settings
/**
 * Get the preferred model from settings
 */
export async function getPreferredModel(workspacePath: string): Promise<string | undefined> {
    const settings = await loadGroupCodeSettings(workspacePath);
    return settings.preferredModel;
}

// @group Settings > GroupCode > Convenience: Update preferred model ID in settings and persist it
/**
 * Set the preferred model in settings
 */
export async function setPreferredModel(workspacePath: string, modelId: string | undefined): Promise<void> {
    const settings = await loadGroupCodeSettings(workspacePath);
    settings.preferredModel = modelId;
    await saveGroupCodeSettings(workspacePath, settings);
}

// @group UserData > TreeState > Persistence: Save tree view expanded/collapsed state to user profile treestate.json
/**
 * Save tree view state (expanded/collapsed nodes) to user profile
 * @param workspacePath The workspace path
 * @param expandedNodes Set of node paths that are currently expanded
 */
export async function saveTreeViewState(workspacePath: string, expandedNodes: Set<string>): Promise<void> {
    try {
        const userPrefsDir = await ensureUserPrefsDir(workspacePath);
        const treeStatePath = path.join(userPrefsDir, 'treestate.json');

        // Convert Set to array for JSON serialization
        const expandedArray = Array.from(expandedNodes);

        await writeFile(treeStatePath, JSON.stringify(expandedArray, null, 2));
        logger.info(`Saved tree state with ${expandedNodes.size} expanded nodes to ${treeStatePath}`);
    } catch (error) {
        logger.error('Error saving tree view state:', error);
    }
}

// @group UserData > TreeState > Persistence: Load tree view expanded nodes from user profile, with default fallback
/**
 * Load tree view state (expanded/collapsed nodes) from user profile
 * @param workspacePath The workspace path
 * @returns Set of node paths that should be expanded
 */
export async function loadTreeViewState(workspacePath: string): Promise<Set<string>> {
    const expandedNodes = new Set<string>();

    try {
        const userPrefsDir = getUserPrefsDir(workspacePath);
        const treeStatePath = path.join(userPrefsDir, 'treestate.json');

        try {
            const content = await readPreference(workspacePath, 'treestate.json');
            const expandedArray = JSON.parse(content);

            if (Array.isArray(expandedArray)) {
                expandedArray.forEach(nodePath => expandedNodes.add(nodePath));
            }

            logger.info(`Loaded tree state with ${expandedNodes.size} expanded nodes from ${treeStatePath}`);
        } catch (error) {
            // File doesn't exist yet, return default expanded state (Favorites section)
            logger.info('No tree state file found, using default state');
            expandedNodes.add('Favorites'); // Expand favorites by default
        }
    } catch (error) {
        logger.error('Error loading tree view state:', error);
    }

    return expandedNodes;
}
export async function getSearchLimit(): Promise<number> {
    const root = getWorkspaceFolders()[0];
    return (root ? await loadGroupCodeSettings(root) : defaultSettings).maxSearchResults;
}

async function readPreference(workspacePath: string, filename: string): Promise<string> {
    try { return await fs.promises.readFile(path.join(getUserPrefsDir(workspacePath), filename), 'utf8'); }
    catch (error) {
        if (!storageDirectory || (error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; }
        return fs.promises.readFile(path.join(os.homedir(), '.groupcode', getWorkspaceHash(workspacePath), filename), 'utf8');
    }
}
