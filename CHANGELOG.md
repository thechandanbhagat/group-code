# Changelog

All notable changes to the "Group Code" extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.11.0] - 2026-12-12

### Added

- Bookmark source lines from the editor and navigate to them alongside `@group` comments. Bookmarks persist in `.groupcode/codegroups.json` across rescans and restarts and can be reattached or removed from either tree view.

### Changed

- Recommend sparse feature-level annotations and document reproducible ESLint and SQLFluff compatibility checks.

### Fixed

- The language-model tool reads, previews, and edits the explicitly requested file rather than an unrelated active editor. Supplied source text remains non-editing.
- Reject manual and AI annotation insertions that split Python backslash continuations.
- Preserve SQL dollar-quoted string contents when indexing, renaming, removing, or generating annotations.

## [1.10.2] - 2026-11-25

### Fixed

- Hover cards count each `@group` annotation once, regardless of how many source lines it covers.

## [1.10.1] - 2026-11-19

### Fixed

- Starring a subgroup keeps its unstarred siblings and its parent’s own source entries visible in the Group Code sidebar and Explorer.
- Show Groups opens the exact file and line selected, including when a group appears on both line 1 and line 10 of the same file.

## [1.10.0] - 2026-10-30

### Added
- Refresh the user guide screenshots and narrated demo, with English captions, quiet instrumental music, and a public YouTube link.
- Publish tested releases to VS Code Marketplace and Open VSX when a matching version tag is pushed.

### Changed
- Use a stacked-layers icon for parent functionality groups.
- Show natural group counts: "1 group" and "4 groups".
- Share group and action icons across trees, group pickers, completions, hover cards, chat, and the status bar; render native theme icons in Markdown surfaces.

### Removed
- Remove the separate "By File" tree view. The Group Code and Explorer views retain the functionality hierarchy, synchronized filtering, and click-to-source navigation.
- Remove file-type nesting within the functionality hierarchy; source entries now appear directly beneath their group.

## [1.9.1] - 2026-10-04

### Performance
- Replace the 30-second workspace scan cutoff with cancellable processing of up to eight files at a time, yielding between files and reporting progress in the status bar, commands, and chat.
- Read ordinary UTF-8 sources without opening editor documents; preserve current buffers and use VS Code decoding for other encodings, encoding detection, and language associations.
- Reuse parsed results by exact content fingerprint, including unannotated files and completed work from cancelled scans. Recheck eligibility each scan and commit the index atomically with newer live edits taking precedence.
- Skip lexical parsing for files without annotation candidates, avoid repeated group-array copies, and count annotation line positions in one pass.

### Fixed
- Return promptly on cancellation even when a filesystem adapter ignores cancellation, and avoid reporting cancelled or superseded scans as successful.
- Respect nested workspace root ownership and directory deletions during concurrent scans.

### Added
- Regression coverage and a configurable synthetic scan benchmark.

## [1.9.0] - 2026-09-15

### Fixed
- Restore production compilation with supported VS Code typings and require VS Code 1.99.1 or newer.
- Bundle the full language registry and register the language-model tool in the manifest.
- Preserve source and line endings during annotation removal, Quick Add, hierarchy conversion, and parent/EOF renames.
- Ignore annotation-like text inside strings and support inline/multiline comments and common mixed-language regions.
- Generate AI annotations as validated structured data; reject failed, cancelled, or stale requests and honor model preferences.
- Reconcile full scans, debounce documents independently, handle file lifecycle events, and persist the latest index with serialized atomic writes.
- Apply root-specific ignore rules and settings; preserve settings during rescans and read legacy personal preferences during storage migration.
- Give explicit slash commands precedence over prompt keywords.

### Changed
- Source edits remain in the editor for review, Undo, and normal saving.
- Disable unsupported browser/virtual-workspace operation and prefer the workspace extension host.
- Remove the ineffective hierarchy toggle; wire remaining settings to runtime behavior.
- Add regression, VSIX, and real extension-host validation with a supported Node CI matrix.


## [1.8.0] - 2026-03-23

### Added
- **Hover Cards for @group Annotations**
  - Rich hover cards appear when hovering over any `@group` comment in the editor
  - Displays the group hierarchy path with visual breadcrumb formatting (Auth › Login › Validation)
  - Shows inline description from the comment or the first indexed description for the group
  - File and occurrence counts — see how many files and locations use this group
  - Lists filenames where the group appears (up to 6, with overflow count)
  - Shows direct sub-groups (children) for parent group annotations
  - Hover is only triggered when the cursor is inside a comment line, avoiding noise
  - Full support for 40+ languages via shared language config with multi-path resolution

- **Comprehensive Unit Test Suite — 193 tests**
  - Tests covering all core modules: `commentParser`, `completionProvider`, `fileUtils`, `groupDefinition`, `groupingUtils`, `hierarchyUtils`, `hoverProvider`, `patternAnalyzer`, `codeGroupProvider`
  - Complete VS Code API mock (`tests/mocks/vscode.ts`) enabling tests without a VS Code host
  - Mocha test framework with TypeScript support

- **CI/CD Pipeline**
  - GitHub Actions workflow testing on Ubuntu, Windows, and macOS × Node 18 & 20
  - `fail-fast: false` across matrix so all OS results are always reported
  - Spec reporter output and test artifact upload on failure (7-day retention)

### Performance
- **Workspace Scan Timeout** — 30-second guard via `Promise.race` prevents extension-host hangs on very large repos; user shown a clear warning with guidance
- **Debounced Tree Refresh** — `CodeGroupTreeProvider.refresh()` coalesces rapid successive calls into a single 50ms-debounced UI update, eliminating flicker
- **Pattern Analysis Cache** — `patternAnalyzer.analyzePatterns()` results cached for 30 seconds, keyed by a monotonic version counter (incremented on every group update) to avoid O(n²) recomputation on every autocomplete keystroke
- **Reduced `getAllGroups()` Calls** — both tree providers hoist the fetch to the top of `getChildren()` so it runs once per call instead of once per child branch
- **Single `document.getText()` per scan** — comment detection now reads the document buffer once and reuses it for all block-comment scans

### Fixed
- **Double-processing on file save** — removed `onWillSaveTextDocument` handler that duplicated work already done by the file-watcher; every save now triggers exactly one `processFileOnSave` call
- **Concurrent tree-state save guard** — `isSavingTreeState` flag prevents overlapping async `saveTreeViewState` calls that could corrupt persisted state
- **Deprecated `fs.rmdirSync`** — replaced with `fs.rmSync` (two call sites)
- **Dead logger condition** — removed hardcoded `machineId === 'someValue'` magic string from console logging guard

### Improved (Type Safety & Code Quality)
- **Exported interfaces** — `FunctionalityMetadata`, `FunctionalitiesData` from `fileUtils.ts`; `LanguageConfig`, `LanguageInfo` from `commentParser.ts`
- **Shared language-config loader** — `commentParser.getLanguageConfig()` exported and reused by both `hoverProvider` and `completionProvider`, replacing duplicated single-path loaders; correctly resolves config in `src/`, `out/`, and falls back to embedded defaults
- **Removed `any` types** — `completionProvider`, `hoverProvider`, `settingsViewProvider`, and `fileUtils` now use proper interfaces throughout
- **Stronger deserialization** — `loadCodeGroups` validates each field type explicitly before constructing `CodeGroup` objects
- **Cross-platform paths** — all file path construction uses `path.join()` instead of string concatenation
- **Security** — removed `md.isTrusted = true` from hover card builder; `rawFunctionality` is user-supplied content from repo comments and must not be rendered in a trusted markdown context
- **Removed dead code** — deleted unused `parseMultiLineBlockComments` function

## [1.7.1] - 2026-02-15

### Added
- **Quick Add Group Feature**
  - New context menu command "Add to Group..." for quickly adding groups to selected code
  - Two modes: Manual Entry and AI-Powered suggestions
  - Manual mode allows selection from existing groups or creation of new ones
  - AI mode uses GitHub Copilot to analyze code and suggest group names and descriptions
  - Support for hierarchical group names with auto-completion
  - Smart comment syntax detection based on file type
  - Automatic tree view refresh after adding groups
  
### Improved
- **Context Menu Organization**
  - Reorganized editor context menu items under "Group Code" group
  - Better visual separation and ordering of group-related commands
  - Added icons for better visual recognition
  
### Enhanced
- **User Experience**
  - Input validation for group names
  - Review and edit capability for AI suggestions
  - Selection wrapping - comments placed above selected code
  - Real-time feedback with success messages

## [1.7.0] - 2026-01-24

### Added
- **File-Based View ("By File")**
  - New tree view that organizes code groups by file location
  - Shows all files containing groups at the top level
  - Groups nested under their respective files, sorted by line number
  - Quick navigation by clicking on files or groups
  - Provides an alternative view to the hierarchical organization
  - Collapsed by default to keep the UI clean

- **Enhanced Filter UI**
  - Filter buttons added to both "Group Code" and "By File" view title bars
  - Search icon button to open filter input
  - Clear filter icon button for quick filter removal
  - Real-time filter status displayed in view message (e.g., "Filtered: auth")
  - Synchronized filtering across all views
  - Type-to-filter functionality continues to work in all views

### Improved
- **View Organization**
  - "Group Code" view now visible/expanded by default
  - "By File" view collapsed by default for cleaner interface
  - Better visual hierarchy with clear filter indicators
  - Workspace-relative file paths for better readability

## [1.6.3] - 2026-01-24

### Fixed
- **Comment Detection for Shell Scripts**
  - Fixed general Group Code operations to use `#` comments for shell scripts instead of defaulting to `//`
  - Improved fallback logic in comment parser to detect shell script file types correctly
  - Added smart heuristic detection for shell, bash, and other hash-comment languages
  - Enhanced debug logging to track language detection issues
  - Now properly handles .sh files throughout the extension, not just in AI generation

### Improved
- **Extension Package Size**
  - Optimized icon file: Reduced from 1.35 MB to 5.54 KB (99.6% reduction)
  - Total package size reduced from 1.45 MB to 113.98 KB (92% smaller)
  - Faster installation and updates

## [1.6.2] - 2026-01-24

### Fixed
- **Shell Script Comment Support**
  - Fixed AI code generation to use `#` comments for shell scripts (.sh files) instead of `//`
  - Added support for `shellscript`, `zsh`, `powershell`, `dockerfile`, and `makefile` language IDs
  - Updated language configuration to properly detect shell script file types
  - Copilot now generates correct comment syntax for all shell-based languages

## [1.6.1] - 2026-01-19

### Added
- **Rename Code Groups Feature**
  - Rename existing code groups directly from the tree view
  - Keyboard shortcut: Press **F2** when focused on a group
  - Context menu option: Right-click any group and select "Rename Group"
  - Input validation to prevent duplicate or invalid group names
  - Progress notifications during rename operations
  - Automatically updates all occurrences across the codebase
- **Syntax Highlighting Improvements**
  - Enhanced syntax highlighting for @group comments across all supported languages
  - Better grammar support in tmLanguage configuration
  - Improved visual distinction for code group annotations

### Changed
- Updated grammar support for multiple programming languages in syntax configuration
- Enhanced internal code groups tracking for better organization

## [1.6.0] - 2026-01-17

### Added
- **AI Model Management**
  - Extended model cache duration from 5 minutes to 24 hours
  - Implemented persistent disk cache for AI models at `~/.groupcode/models-cache.json`
  - Models cached globally in user's home directory, survives VS Code restarts
  - Automatic background refresh when cache exceeds 12 hours
  - Manual refresh button in Settings UI for on-demand model updates
  - Silent refresh does not block UI or interrupt workflow
- **Development Configuration**
  - Added `.vscodeignore` file to exclude unnecessary files from extension package
  - Excludes source files, tests, and large demo GIFs to reduce package size
  - Added `.vscode/settings.json` for terminal auto-approval
  - Updated `.claude/settings.local.json` with additional build commands

### Changed
- Demo GIF references in README now use GitHub raw URLs for marketplace compatibility
- Improved settings panel load times with cached models
- Better offline experience with persistent cache

### Fixed
- Fixed malformed HTML in settings webview
- Corrected JavaScript event listener placement for clear all groups button
- Improved error handling for cache operations
- Better fallback mechanisms for missing or corrupt cache files

### Improved
- Reduced network requests for model fetching
- Better logging for cache operations
- Graceful fallback to default models if fetch fails

## [1.5.1] - 2026-01-15

### Added
- **Package & Distribution**
  - Added browser field to support web-based VS Code environments
  - Added extensionKind configuration (UI and workspace modes)
  - Better compatibility across VS Code Desktop, Web, and Remote scenarios
- **Documentation**
  - Added comprehensive CHANGELOG.md tracking version history from v1.0.0
  - Follows Keep a Changelog format and Semantic Versioning guidelines
  - Added visual demos with GIF animations for navigation and Copilot generation
  - Added `resources/groupcode.gif` (navigation demo)
  - Added `resources/groupcode1.gif` (Copilot generation demo)
- **Code Quality & Maintainability**
  - Added 260 new @group annotations across entire codebase
  - All major modules now have hierarchical functionality tags
  - Updated functionalities.json to track 260 total functionalities
  - Complete hierarchical structure with parent-child relationships
  - Detailed metadata including hierarchy levels (1-3 deep), group counts, and file type associations

### Changed
- Simplified README changelog section to reference CHANGELOG.md
- Improved documentation structure and readability

## [1.5.0] - 2026-01-11

### Added
- **Favorites System**: Mark important code groups as favorites with star icons for quick access
  - Toggle favorites by clicking star icon on any group
  - Dedicated favorites section at top of tree view
  - Hierarchical favorites (favorite parent to favorite all children)
  - Visual indicators with star icons
  - Context menu option to toggle favorites
  - Persistent across sessions
- **User Profile Storage**: Personal preferences stored per-user in OS profile
  - Per-user preferences to prevent Git conflicts
  - Git-safe storage (doesn't clutter workspace)
  - Persistent storage survives workspace moves/deletions
  - Multi-workspace support with different favorites per project
  - Storage locations:
    - Windows: `%USERPROFILE%\.groupcode\<workspace-hash>\`
    - macOS/Linux: `~/.groupcode/<workspace-hash>/`
- **Tree View State Persistence**: Tree view remembers expansion/collapse state
  - Automatic restoration of last expansion state
  - Per-workspace tree state
  - Auto-save with debouncing to reduce I/O
  - Better user experience on restart

## [1.4.3] - 2025-12-XX

### Fixed
- Fixed infinite loading when fetching available AI models in settings panel
- Improved API stability by removing problematic parameters from model selection

## [1.4.1] - 2025-11-XX

### Removed
- Removed markdown file support to focus on programming languages only

### Changed
- Data structure simplification: removed global `lastUpdated` timestamp from functionalities.json
- Improved file type filtering with cleaner separation between documentation and code files

## [1.4.0] - 2025-11-XX

### Added
- **Settings UI Panel**: Visual settings editor with intuitive controls
  - Quick access via toolbar settings icon
  - Real-time configuration updates
  - Direct `.groupcode/settings.json` editing option
- **Model Selection & Configuration**
  - Use preferred AI model from Copilot Chat
  - Configurable model settings in `.groupcode/settings.json`
  - New command: `Group Code: Set Preferred AI Model`
- **Enhanced User Experience**
  - Clickable group references in chat output
  - Jump to location with single click
  - Centralized file extension support

### Improved
- **Better .gitignore Support**
  - Full .gitignore pattern conversion to VS Code globs
  - Proper directory exclusion (`.venv`, `node_modules`, `__pycache__`)
  - Correct file pattern handling (`*.pyc`, `*.log`)

## [1.3.0] - 2025-10-XX

### Added
- **Hierarchical Grouping**
  - Multi-level organization using `>` separator (e.g., `@group Auth > Login > Validation`)
  - Flexible depth with unlimited nesting levels
  - Smart tree view with folder icons, collapsible nodes, and group counts
  - Breadcrumb navigation in chat responses
  - Hierarchy autocomplete with intelligent path suggestions
- **Live Updates & Enhanced Scanning**
  - Real-time sidebar refresh when adding/editing @group comments
  - Scan current file: `@groupcode /scan`
  - Scan workspace: `@groupcode /scan workspace`
- **Two-Mode Generation**
  - Safe mode: Only adds missing @group comments
  - Update mode: Regenerates all groups with confirmation prompt
  - Smart confirmation to prevent accidental changes
- **Improved Duplicate Detection**
  - Enhanced similarity detection for group names
  - Word order variation detection
  - Consolidation suggestions for similar groups

### Changed
- Updated VS Code engine requirement to 1.99.1
- Improved tree view UI with better visual hierarchy
- Enhanced hierarchy search support in `@groupcode find`

## [1.2.0] - 2025-09-XX

### Added
- **GitHub Copilot Chat Integration**
  - @groupcode chat participant
  - Natural language interaction with code groups
- **AI-Powered Code Organization**
  - Automatic code group generation
  - Workspace-wide generation support
  - Language model tool for Copilot integration
- **Smart Features**
  - Format detection and auto-correction (colon vs dash)
  - Real-time tree view updates
  - Semantic duplicate detection
  - AI-powered semantic similarity checking
  - Comprehensive word form normalization (150+ variations)

### Fixed
- Corrected format to use colon (:) instead of dash (-)

### Improved
- Scanning performance optimizations
- Enhanced error handling and user feedback

## [1.1.0] - 2025-08-XX

### Added
- Support for 40+ programming languages
- Enhanced code completion with inline documentation
- Support for inline code group comments
- Better block comment detection
- Git-aware file scanning

### Improved
- Performance optimizations for large workspaces
- More robust language detection

## [1.0.0] - 2025-07-XX

### Added
- Initial release
- Cross-file code organization
- Unified tree view for code groups
- Quick navigation between related code sections
- Automatic workspace scanning
- Status bar integration
- Support for major programming languages
- Basic code completion for @group tags

---

## How Versioning Works

This project follows [Semantic Versioning](https://semver.org/):
- **MAJOR** version (1.x.x): Incompatible API changes
- **MINOR** version (x.5.x): New functionality in a backward-compatible manner
- **PATCH** version (x.x.3): Backward-compatible bug fixes
