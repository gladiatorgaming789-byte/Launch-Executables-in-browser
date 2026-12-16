# Contributing to LaunchBox

LaunchBox is intentionally a self-contained website: the application must still run by opening `index.html` directly. Do not add a server requirement, build step for end users, browser extension, remote script, stylesheet, font, or runtime network dependency.

## Parallel work without stepping on each other

1. Start each task from the latest `main`.
2. Create a short-lived branch named `feature/<topic>`, `fix/<topic>`, or `docs/<topic>`.
3. Keep each pull request focused on one independently reviewable change.
4. Before editing, check open pull requests and coordinate ownership of shared files.
5. Avoid having multiple contributors edit `index.html` at the same time. It currently contains most of the application, so overlapping edits are likely to conflict even when contributors work on different features.
6. Prefer separate files for new modules, tests, and documentation. When extracting code from `index.html`, coordinate that as a dedicated change before parallel feature work depends on it.
7. Rebase or update your branch from `main` before requesting final review. Resolve conflicts locally and rerun validation.
8. Open a pull request instead of pushing feature work directly to `main`. Do not force-push shared branches.

## Pull request checks

Every pull request must pass the **Validate self-contained app** GitHub Actions check. It verifies the HTML shell, checks inline JavaScript syntax with Node.js, and rejects external `src`/`href` assets that would break the offline, single-file requirement.

The workflow uses read-only repository permissions and runs for pull requests, pushes to `main`, and merge-queue validation. A new commit supersedes an older in-progress CI run for the same pull request.

## Review checklist

- [ ] The app still opens directly from `index.html`.
- [ ] No runtime network, server, installation, or external dependency was introduced.
- [ ] Changes are scoped and do not overwrite another contributor's work.
- [ ] Relevant manual browser checks were performed and described.
- [ ] The GitHub Actions checks pass.
- [ ] Documentation is updated when behavior or limitations change.

## Important limitation

Git branches and GitHub Actions reduce integration risk; they cannot make simultaneous edits to the same lines conflict-free. The safest long-term improvement is to split the large inline application script into independently owned modules while keeping a no-build, local-file-compatible distribution path.
