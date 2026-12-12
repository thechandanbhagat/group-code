# Annotation lint compatibility

Checked on 2026-10-31 for Group Code 1.10.0. Short, native `@group` comments passed the configurations below without annotation-pattern exclusions. This is a fixture check, not a guarantee for every repository configuration, plugin, SQL dialect, or template engine.

The check calls the extension's production `formatAnnotation()` for JavaScript, TypeScript, and SQL, then compares unannotated code with standalone, indented, and inline annotations. It also checks an ordinary JS block comment, annotations beside JSDoc, and a tag inside JSDoc. Generated fixtures and machine-readable results are saved in the ignored `artifacts/lint-compatibility/` directory.

## Tested tools and results

Environment: Node 26.0.0, Python 3.12.14, macOS arm64.

| Check | Configuration | Result |
| --- | --- | --- |
| ESLint 10.14.0, `@eslint/js` 10.0.1 | JS recommended rules | Baseline and short standalone, indented, inline, and block annotations pass. |
| typescript-eslint 8.72.1, TypeScript 6.0.3 | Recommended rules, without type-aware linting | Baseline and short TS annotations pass. |
| ESLint Stylistic 5.10.0 | `spaced-comment: always` | Generated `// @group …` comments pass. |
| ESLint `no-warning-comments` | Default warning terms, rule enabled | Tags pass; a `TODO` control fails as expected. |
| eslint-plugin-jsdoc 65.4.2 | `jsdoc/check-tag-names`, default settings | Ordinary navigation comments beside JSDoc pass. `@group` inside JSDoc also passes; an unknown-tag control fails. |
| SQLFluff 4.5.0 | Default rules, separately with `ansi`, `postgres`, and `tsql`; default Jinja templater on plain SQL | Baseline and short standalone, indented, and inline annotations pass in all three dialects. |
| SQLFluff 4.5.0 | Default 80-character line limit | Long annotation and ordinary long bookmark comments both report `LT05` in all three dialects. |
| ESLint Stylistic 5.10.0 | Explicit `max-len: 80` for code and comments | A long annotation reports `@stylistic/max-len`. |
| ESLint Stylistic 5.10.0 | Explicit `spaced-comment: never` | Both a generated annotation and an ordinary spaced bookmark report `@stylistic/spaced-comment`. |

All **35 cases** passed, including controls that must produce diagnostics. ESLint uses an explicit configuration with configuration-file discovery disabled. SQLFluff uses `--ignore-local-config`, ignores no rule families, and disables `noqa` suppression. No blanket comment exclusions are used.

## What this means for projects

Annotations are ordinary source comments, so developers should follow their existing comment conventions and run their usual lint command. `@group` itself did not cause a syntax or lint error in the tested configurations. The observed failures concern comment length or an explicitly selected spacing policy, which also affect ordinary bookmark comments.

- Keep the whole annotation, including indentation, within the project's line limit. SQLFluff checks comment lines against an 80-character limit by default; shorten the hierarchy or description when necessary. Keep each annotation on one line and place longer explanations separately.
- Prefer the generated ordinary comment style (`// @group …` for JS/TS, `-- @group …` for SQL). Keep navigation comments separate from existing JSDoc. Even when the linter accepts the tag, a documentation generator may interpret it: [TypeDoc uses `@group` to organize API documentation](https://typedoc.org/documents/Tags._group.html).
- If lint reports a problem, inspect the exact rule, configuration, and installed plugin version. Fix the comment to fit the team's convention. A targeted configuration decision may be appropriate for a team's custom policy; adding blanket linter ignores is not a prerequisite for Group Code.
- Run checks with your project's actual SQL dialect and templater. These plain SQL fixtures do not exercise dbt, Jinja macros, custom rules, or every supported dialect. The ESLint fixtures do not exercise type-aware rules or every documentation plugin configuration.

## Use a few feature landmarks

Start with a few annotations at useful entry points, such as a feature's handler, SQL query, and UI section. Add another only when it creates a useful navigation destination. There is no requirement to annotate every function or line.

Reuse a full path deliberately across related files:

```typescript
// @group Checkout > Payments: Charge order
```

```sql
-- @group Checkout > Payments: Read paid orders
```

Use distinct paths for distinct features, such as `Checkout > Validation` and `Account > Validation`. A shared generic path intentionally puts entries in the same group; it does not infer feature ownership. Update or remove stale annotations as responsibilities change, and review AI-generated suggestions for excess detail before saving. As with other source comments, annotation edits appear in Git history.

## Reproduce

Run from the repository root after `npm ci`. The optional lint tools stay under the ignored `artifacts/` directory and do not change the extension's dependencies. These pinned plugin versions require Node **22.22.2+ within 22.x, or 24.15.0+**; the recorded run used Node 26. Python 3.12 is used below.

```sh
npm install --prefix artifacts/lint-compatibility/tools --no-save --package-lock=false --ignore-scripts --no-audit --no-fund eslint@10.14.0 @eslint/js@10.0.1 typescript-eslint@8.72.1 typescript@6.0.3 @stylistic/eslint-plugin@5.10.0 eslint-plugin-jsdoc@65.4.2
python3.12 -m venv artifacts/lint-compatibility/venv
artifacts/lint-compatibility/venv/bin/python -m pip install 'sqlfluff==4.5.0'
npm run build:tests
node scripts/check-lint-compatibility.js
```

On Windows, use the virtual environment's `Scripts/python.exe` instead of `bin/python`. The checker selects `Scripts/sqlfluff.exe` automatically. Top-level tool versions are pinned; their transitive dependencies follow the package registries when installed.

The runner exits unsuccessfully if a clean fixture gains diagnostics or an expected diagnostic disappears. Inspect the generated fixture sources and `results.json` for exact inputs and installed tool versions.

Rule references: [ESLint warning comments](https://eslint.org/docs/latest/rules/no-warning-comments), [Stylistic comment spacing](https://eslint.style/rules/spaced-comment), [JSDoc tag validation](https://github.com/gajus/eslint-plugin-jsdoc/blob/main/docs/rules/check-tag-names.md), [SQLFluff line length](https://docs.sqlfluff.com/en/stable/reference/rules/layout.html#lt05-layout-long-lines), and [SQLFluff defaults](https://docs.sqlfluff.com/en/stable/configuration/defaults).
