# Serverless Cloud Notepad · Personal edition

[简体中文](README-zh_CN.md) · [Upstream project](https://github.com/s0urcelab/serverless-cloud-notepad) · [MIT license](LICENSE)

This fork of [s0urcelab/serverless-cloud-notepad](https://github.com/s0urcelab/serverless-cloud-notepad) keeps the original editor and note URLs. One administrator manages the notes. Readers open a Markdown page without signing in as the administrator.

> **Every saved note without a password is public.** This includes existing notes whose old sharing switch was off. Anyone who knows or guesses the name can read the note. Review existing notes before connecting a production namespace. For sensitive content, set a note password before typing.

## Using the notebook

| Path | Purpose | Access |
| --- | --- | --- |
| `/` | Start a note at a random address | Administrator |
| `/own` | Edit the note named `own` | Administrator and the note password if set |
| `/list` | Find, open and export notes | Administrator |
| `/share/own.md` | Read the rendered Markdown | Anyone, or readers with the note password |

Replace `own` with any single-segment note name. The read-only URL always appends `.md`, so `/file.md` becomes `/share/file.md.md`. Use **Read link** in the editor to copy it. The page displays HTML rendered from Markdown, with line breaks matching the editor preview. Unlocking the page grants read-only access for one hour.

## Changes from upstream

- **Administration.** Password-only sign-in protects editing and the note list. The list sorts by modification time and supports searching and exporting the visible notes on the current page as JSON. Locked notes are skipped.
- **Storage.** A single `NOTES` KV namespace holds the text and metadata. The old `SHARE` binding, sharing switch and random share links are gone. Existing note keys and note passwords still work when the original salt is retained.
- **Saving.** Edits save after a short pause. Identical content skips the write. Clearing the editor shows a deletion button and requires confirmation. Empty or malformed saves cannot delete notes.
- **Request handling.** Private routes check authentication before reading KV. Login and public read requests have separate per-IP rate limits.
- **Build.** The module Worker uses Wrangler 4. CSS, scripts and Markdown dependencies are served through Workers Static Assets. The build uses the npm lockfile and does not load scripts from the upstream branch.

## Run locally

Use Node.js 22 or later and npm. Create a local `.dev.vars` file beside `wrangler.toml`. Set `ADMIN_PASSWORD`, `SCN_SALT` and `SCN_SECRET` to three separate test values, one `NAME=value` per line. This file is ignored by Git.

```sh
npm ci
npm test
npm start
```

Open the local URL printed by Wrangler and visit `/list`. Local KV data stays in `.wrangler/`. Run `npm run build` to rebuild static assets after changing `static/`.

## Configure Cloudflare

In [wrangler.toml](wrangler.toml), check the Worker name and replace `<NOTES_KV_BINDING_ID>` with the ID of your existing notes namespace or a new empty namespace. Keep the binding name `NOTES`.

| Placeholder in `[vars]` | Purpose |
| --- | --- |
| `<ADMIN_PASSWORD>` | A strong, unique administrator password |
| `<SCN_SALT>` | Salt for note passwords. Reuse the original value when migrating. |
| `<SCN_SECRET>` | A separate random signing key for session cookies |

Choose one way to provide the three values. Placeholder values are rejected.

- **Cloudflare dashboard.** Remove the three assignment lines under `[vars]` and configure the same names under the Worker's Variables and Secrets. The template sets `keep_vars = true`. Explicit assignments in the file take precedence.
- **Local configuration.** Replace the placeholders in a private copy of the configuration. Values in `[vars]` are plain text. Never commit real credentials. Local `.dev.vars` values are for development only.
- **GitHub Actions.** The manual [workflow](.github/workflows/deploy.yml) requires the configured KV ID and four repository secrets named `CLOUDFLARE_API_TOKEN`, `ADMIN_PASSWORD`, `SCN_SALT` and `SCN_SECRET`. It removes the three template assignments in the runner before deploying.

The template disables `workers.dev` and preview URLs. Attach a custom domain or route, or set `workers_dev = true` to use the default address. For a local CLI deployment, run the following commands from the project directory. Only the last command publishes the Worker.

```sh
npx wrangler login
npx wrangler deploy --dry-run
npx wrangler deploy
```

The project does not delete the old sharing namespace. KV updates may take time to reach other locations. Removing a password makes the note public again.
