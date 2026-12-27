# RepoLens

Paste a public GitHub URL to get a Gemini-written architecture breakdown, a file browser, a web research brief and an interactive HTML simulation of the project.

## Run

Needs Node 22.18 or later.

```bash
npm install
cp .env.example .env   # set GEMINI_API_KEY; GITHUB_TOKEN is optional
npm run dev            # http://localhost:3000
```

Production: `npm run build`, then `NODE_ENV=production npm start`.

## Checks

`npm run lint` and `npm test`.

## Deploy (Render)

1. Push this code to GitHub. In Render choose New > Blueprint and pick the repo.
2. Note the site address Render gives you, and use it as `APP_URL`.
3. On GitHub go to Settings > Developer settings > OAuth Apps > New. Homepage: `APP_URL`. Callback: `APP_URL/auth/callback`.
4. Put the client ID, client secret, Gemini key and `ALLOWED_USERS` into Render's environment settings, then redeploy. The first deploy fails until these are set.

Any Docker host works too, using the `Dockerfile` and the variables in `.env.example`.
