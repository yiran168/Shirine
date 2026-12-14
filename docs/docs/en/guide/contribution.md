# Contributing

Start with [local development](./development). Use a separate branch and test data to keep production unchanged.

## Find the relevant code

| Location | Responsibility |
| --- | --- |
| `client/src/pages` and `client/src/components` | Astro routes, Svelte controls and the admin panel |
| `client/src/utils` and `client/src/services` | Page data, formatting and the same-origin API client |
| `server/src/routes` and `server/src/core` | Worker endpoints, permission checks and media access |
| `server/src/db` | D1 schema, migrations and presets |
| `shared` | Content processing shared between the frontend and backend |
| `test` | Bun tests and simulated services |
| `docs/docs` | Rspress documentation in English and Chinese |

## Before submitting

1. Add a regression test under `test`. For permission changes, cover guests, readers, administrators and the signed-out state.
2. Check desktop and mobile layouts, direct page loads, in-site navigation and browser history. For uploads verify the saved reference and media library entry.
3. Run the [test checklist](./testing). For database changes, explain how an existing installation can upgrade while keeping its data.
4. Use the [commit conventions](./commit-convention). Summarize the impact, completed checks and any untested integrations in the pull request. Remove credentials and personal information from logs and screenshots.

Merging to `main` triggers [deployment](./release). Check the target resources and migration plan before publishing.
