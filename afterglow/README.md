# Afterglow — private digital diary

Static front end (`public/`) + one Netlify Function (`netlify/functions/api.mjs`) that stores accounts and diary pages in **Netlify Blobs** (built in, no database to set up).

## Deploy
1. Push this folder to a GitHub repo.
2. Netlify → Add new site → Import from Git → pick the repo. Settings are read from `netlify.toml` (publish `public`, functions `netlify/functions`). No build command needed.
3. Deploy. Open the site and create the two accounts.

## Local test (optional)
`npm i -g netlify-cli && npm install && netlify dev`

## Notes
- Passwords are hashed with scrypt; sessions are signed tokens valid 30 days.
- Link = request + accept. Linked users can read each other's pages; only the owner can edit or delete.
