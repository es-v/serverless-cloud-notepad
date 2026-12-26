# Serverless Cloud Notepad · Personal edition v2.0.0

[简体中文](README-zh_CN.md) · [Upstream project](https://github.com/s0urcelab/serverless-cloud-notepad) · [MIT license](LICENSE)

This personal edition of [s0urcelab/serverless-cloud-notepad](https://github.com/s0urcelab/serverless-cloud-notepad) keeps the original editor and stores each note under its existing KV key. Open `/own` to read a note and `/edit/own` to edit it.

## What's changed since v1.0.0

| Feature | v1.0.0 | v2.0.0 |
| --- | --- | --- |
| Read a note | `/share/own.md` | `/own` |
| Edit a note | `/own` | `/edit/own` |
| New notes | Public by default | Administrator only by default |
| Share without a password | Automatic | Turn on **Share** in the editor |
| Remove a note password | The note becomes public | The note becomes private |
| Note list | Public or password-protected links | Separate edit and read links showing who can read each note |

**Upgrading an existing notebook.** Update bookmarks and replace links you sent to readers. Old `/share/own.md` links return 404. The old editor URL now opens the Markdown reader. No KV migration is required. Existing notes with a password still require that password to read. Other notes are private unless their metadata explicitly sets `share` to `true`. Review the access column in `/list` after upgrading.

## Reading and editing

Sign in at `/` to start a note at a random edit URL, or open `/edit/own` to choose a name. Replace `own` with any single path segment except `list` and `robots.txt`. Use **Read link** to copy the reader URL. Copying the link leaves permissions unchanged.

| Note state | Read at `/own` | Edit at `/edit/own` |
| --- | --- | --- |
| Private | Administrator | Administrator |
| Shared without a password | Anyone with the URL | Administrator |
| Password-protected | Note password only | Administrator and note password |

Setting a note password turns on sharing and locks the switch. Readers enter the note password directly and can read that note for one hour. To make it private, clear the password. To make it public afterward, turn on **Share**.

## Changes from upstream

- **Administration.** Password-only sign-in protects editing and the note list. The list sorts by modification time and supports searching and exporting the visible notes on the current page as JSON. Locked notes are skipped.
- **Storage.** A single `NOTES` KV namespace holds the text and metadata. The sharing switch updates note metadata without a separate `SHARE` binding. Existing note keys and note passwords still work when the original salt is retained.
- **Saving.** Edits save after a short pause. Identical content skips the write. Clearing the editor shows a deletion button and requires confirmation. Empty or malformed saves cannot delete notes.
- **Request handling.** Edit and list routes check administrator access before reading KV. Login and public read requests have separate per-IP rate limits.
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

The project does not delete the old sharing namespace. KV updates may take time to reach other locations.
