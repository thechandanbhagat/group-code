# Pending work

Snapshot updated 2026-12-12 on `main` (last release: **1.10.2**, commit `b450103`). No open GitHub issues or pull requests were found during the initial inventory.

## 1. Line bookmarks (implemented, not yet released)

You can bookmark a source line without adding an `@group` comment. Bookmarks appear alongside comment-based entries in both tree views and in **Show Code Groups**. They are stored in `.groupcode/codegroups.json` with `"source": "bookmark"`. Rescans and restarts preserve them.

### Scope

| Area | Changes |
| --- | --- |
| Commands ([package.json](../package.json)) | `groupCode.addBookmark` (**Add to Group as Bookmark…**) is in the editor context menu and the Command Palette. `groupCode.reattachBookmark` and `groupCode.removeBookmark` appear only on `groupCodeBookmark` tree items. |
| Anchoring ([bookmarkAnchors.ts](../src/utils/bookmarkAnchors.ts), new) | Each bookmark captures the line's text, the text before and after it, and the qualified symbol when one is available. These are used to find the line again after edits. Relevant functions: `prepareBookmarkPlacement`, `captureBookmarkAnchor`, `prepareBookmarkResolver` and `resolveBookmarkLine`. |
| Storage ([bookmarkIndex.ts](../src/utils/bookmarkIndex.ts), new) | `BookmarkIndex` keeps bookmarks for each workspace folder. `workspaceFolderForPath` finds the folder that owns a file. |
| Integration | [extension.ts](../src/extension.ts), [codeGroupProvider.ts](../src/codeGroupProvider.ts), [codeGroupTreeProvider.ts](../src/codeGroupTreeProvider.ts), [groupDefinition.ts](../src/groupDefinition.ts), [fileUtils.ts](../src/utils/fileUtils.ts) and [quickAddGroup.ts](../src/utils/quickAddGroup.ts) are updated. Renaming or moving a file in the Explorer updates its bookmark paths. |
| Tests | [bookmarkAnchors.test.ts](../tests/unit/bookmarkAnchors.test.ts) is new. [fileUtils.test.ts](../tests/unit/fileUtils.test.ts), [workspaceReliability.test.ts](../tests/unit/workspaceReliability.test.ts) and [integration/index.ts](../tests/integration/index.ts) are updated. |
| Docs | [README.md](../README.md) covers bookmarking, the storage format and team-sharing guidance. The best-practice section now recommends sparse annotations at feature entry points. The user guide and [CHANGELOG.md](../CHANGELOG.md) (Unreleased → Added) are also updated. |

### Related: annotation lint compatibility

- [LINT_COMPATIBILITY.md](LINT_COMPATIBILITY.md) records the ESLint, typescript-eslint and SQLFluff configurations that were tested. All 35 fixture cases passed.
- [check-lint-compatibility.js](../scripts/check-lint-compatibility.js) is the script that reproduces the check. It writes its results to the ignored `artifacts/lint-compatibility/` directory.
- The README has a new "Linting and Comment Conventions" section that links to this check.

### Status

- `npm run build` passes.
- The unit suite passes: 293 tests, after `npm run build:tests`.
- Extension-host integration checks pass against VS Code 1.99.1.
- `npm run test:package` passes: 31 VSIX entries and all 45 language definitions verified.
- `node scripts/check-lint-compatibility.js` passes all 35 cases.
- Bookmark implementation and tests, documentation and lint checks, generated indexes, and this report are being committed separately. No version bump or release is included.

### Remaining steps

1. Test manually in the Extension Development Host:
   - add, reattach and remove a bookmark from both tree views;
   - rename and move a bookmarked file;
   - in a multi-root workspace, confirm that each bookmark is saved to its own folder's index.
2. Decide whether to add a CHANGELOG entry for the lint-compatibility documentation and the README best-practice changes.
3. Choose the next version, bump it, and release. Version 1.11.0 is suggested because bookmarks are a new feature.

The regenerated `.groupcode/codegroups.json` and `functionalities.json` indexes are included in their own commit. Both parse as JSON and contain no absolute home-directory paths.

### Known limitations (documented)

- Moving code to a different workspace folder does not move its bookmarks. Add the bookmark again in the new location and remove the old entry.
- Group Code 1.10.1 and earlier can overwrite bookmark entries when saving the index. Everyone on a team should use a version that supports bookmarks.

## 2. Backlog ([BACKLOG.md](BACKLOG.md))

- [ ] **Peek Group Locations.** Open VS Code's Peek view from a group to browse all of its annotations across files, with a source preview and a jump to the exact annotation ([codeGroupProvider.ts](../src/codeGroupProvider.ts)).
- [ ] **Review generated annotations per file.** After workspace generation, show a diff for each file so the user can apply or skip it. Applying should use the previewed proposal and detect edits made since the preview ([chatParticipant.ts](../src/utils/chatParticipant.ts)).

Once bookmarks ship, add a completed section for the chosen release version to the backlog.

## 3. Repository housekeeping

- Review remote branches `origin/develop` and `origin/feat/v1.8.0-perf-type-safety-tests` before considering cleanup. Their names alone do not establish that they are stale or safe to delete.
