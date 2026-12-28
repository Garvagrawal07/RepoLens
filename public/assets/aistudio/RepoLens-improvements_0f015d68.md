# RepoLens: Improvement Plan

Reviewed against commit `165f587`. Goal: a more advanced app with more accurate simulations.

## Where things stand

RepoLens fetches a repository's tree and a few files, then asks Gemini for two things in parallel: an architecture analysis and a single-file HTML simulation. The repository's code never runs, so the simulation is the model's best guess from excerpts.

The type check passes and all 11 tests pass. None of them measures how closely a simulation matches the real app.

Running the file-ranking logic on a local copy of RepoLens gave these results:

| File | Characters in file | Characters sent to the simulator |
|---|---:|---:|
| `src/App.tsx` | 37,733 | 3,000 |
| `server.ts` | 8,133 | 3,000 |
| `vite.config.ts` | 1,776 | 1,776 |
| `index.html` | 1,311 | 1,311 |
| `package.json` | 926 | 926 |
| `tsconfig.json` | 561 | 561 |
| `src/main.tsx` | 159 | 159 |
| `server/gemini.ts` | 13,675 | 0 |
| `src/components/*` | 43,884 | 0 |

The simulator sees about 10,700 of 137,000 characters (around 8%, excluding the lockfile).

Priority key: **P0** fix first, **P1** major gain, **P2** later.

---

## 1. Simulation accuracy

### 1.1 Select files by following imports (P0)
**Problem:** `scoreKeyFile` ranks mostly by filename and folder, so config files beat real UI components.

**Change**
- Start from entry points (`index.html`, `main.tsx`, `server.ts`, the `package.json` scripts).
- Parse `import` and `require` statements and walk the dependency graph. Do the equivalent for Python, Go and Dart later.
- Always include routes, pages, components, shared types, global styles and theme config.
- Replace the fixed per-file caps with one total budget, shared by importance.
- For oversized files, keep exports, types, JSX and route definitions instead of the first N characters.

**Files:** `server/github.ts`, `server/gemini.ts`

**Done when:** every component imported by `App.tsx` reaches the model, in full or summarised.

### 1.2 Analyse first, then simulate (P0)
**Problem:** `Promise.all` in `server.ts` means the simulator never sees the analysis.

**Change**
- Run the analysis first.
- Extend its schema with `screens`, `routes`, `controls`, `states` (empty, loading, error) and `dataShapes`, each with a `fileRef`.
- Pass that specification to the generator as a checklist.

**Trade-off:** the preview takes longer to appear. Show the analysis while it builds.

### 1.3 Give refine the source code (P0)
**Problem:** `refineSimulation` gets the current HTML, the instruction and the app and repo names, but no source.

**Change:** send the relevant source files and the specification with each refinement. Ask for targeted patches rather than a full rewrite, so working parts stay unchanged.

### 1.4 Verify and repair the output (P1)
**Problem:** `extractHtmlDocument` only checks that the document starts and ends properly.

**Change**
- Load the HTML in a headless browser with network access blocked.
- Collect console errors, click each control and check that something changes.
- Check the specification's controls are present.
- Send failures back to the model for one repair pass.

**Note:** a headless browser needs more memory than a small free hosting plan may offer. A lighter first step is to report `window.onerror` from the preview with `postMessage`.

### 1.5 Add a Deep mode (P1)
**Problem:** generation uses Flash-Lite, `thinking_level: 'minimal'` and a target under 14 KB.

**Change:** keep this as **Fast** mode. Add **Deep** mode with a stronger model, more thinking and a larger size target. Check current model names and quotas before choosing.

### 1.6 Separate real from invented (P1)
- Label each screen and response as "from source" or "invented".
- Check that every `fileRef` in the analysis exists in the tree.
- List what was left out, such as auth, payments or external APIs.

### 1.7 Use templates per app type (P2)
Write separate instructions for web apps, CLIs, libraries, APIs and games. For CLIs, extract the real commands and flags. For APIs, extract real routes, parameters and status codes.

---

## 2. Bugs and reliability

### 2.1 File explorer cuts off key files (P0)
Key files are fetched with a 5,500-character cap, and `FileExplorer` shows that cached copy. Other files load with a 24,000-character cap. Fetch the full file when `truncated` is true.

### 2.2 Failed refinements lose the typed instruction (P1)
`PreviewPane` clears the input as soon as you submit. Clear it only after success.

### 2.3 Refinements have no undo (P1)
Each result replaces the last, including in history. Keep a version list with undo and compare.

### 2.4 Partial results can be lost (P1)
If either Gemini call fails, the other is aborted. After 1.2, keep the analysis and offer **Retry simulation**.

### 2.5 GitHub rate limits (P1)
Unauthenticated API access is limited, and my live test run hit that limit. Set `GITHUB_TOKEN`, cache snapshots by commit SHA and show when the limit resets.

### 2.6 History storage (P2)
Only six entries fit the current design, in `localStorage`. Move to IndexedDB.

---

## 3. Security

### 3.1 The preview's CSP can be skipped (P0)
`withCsp` adds nothing if the HTML already appears to contain a CSP meta tag. Generated HTML could carry a permissive one, for example after instructions hidden in a repository's files.

**Change:** always inject your own policy first, ignoring any existing one. Update the related test.

### 3.2 Treat repository content as untrusted (P1)
Tell the model that file contents are data, not instructions, and mark their boundaries clearly.

### 3.3 Do not trust client-sent context (P1)
`/refine` and `/research` accept `snapshot` and `analysis` from the browser. Store them server-side under an ID, or validate their shape and size. The rate limiter is in memory, so it resets on restart.

---

## 4. Advanced features

| Feature | What it does | Priority |
|---|---|---|
| Run real code | Run React or Vite front ends with Sandpack or WebContainers (check licence terms). Mock the backend. Fall back to the AI simulation. | P1 |
| Flow tracing | Clicking a control highlights its function and architecture node. | P2 |
| Visual reference | Compare with repo screenshots or the homepage. | P2 |
| Ask the repo | Chat answers that cite files and lines. | P2 |
| Branch or commit compare | Show what changed between two versions. | P2 |
| Export | Download the analysis as Markdown with diagrams. | P2 |

---

## 5. Code quality and testing

- Split `App.tsx` into build, refine and research hooks plus view components.
- Validate Gemini's JSON against the schema instead of casting it.
- Add tests for file selection, URL parsing and SSE handling.
- Build a benchmark of five to ten repositories with a written checklist of expected screens and controls.
- Score each run: items present and working, divided by items expected.

---

## Roadmap

| Phase | Items | Outcome |
|---|---|---|
| 1 | 2.1, 3.1, benchmark from section 5 | Known bugs fixed, baseline score recorded |
| 2 | 1.1, 1.2, 1.3 | Largest expected accuracy gain |
| 3 | 1.4, 1.5, 1.6, 2.2 to 2.5 | Reliable, honest previews |
| 4 | Section 4 and remaining items | Advanced features |

Re-run the benchmark after each phase, so you can see whether accuracy actually improved.
