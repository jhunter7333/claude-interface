# Claude Interface

This repo is the Claude Interface: the Mac app the owner uses to run and watch many Claude Code sessions at once. When the owner says "the dashboard", "the board", "this interface", "the app", a card, Darrow, the orbit or away mode, they mean this app. If you were opened from its **Support** button, you are running inside it: the owner is looking at it right now and wants you to fix something in it or add to it.

## What is where

- Electron + Preact + TypeScript, built with electron-vite; tests are Vitest (happy-dom for the renderer).
- `src/main/`: the app's back end.
  - `index.ts`: wiring.
  - `state.ts`: the session state machine (work / ask / wait / stall / ready, and so on), fed by Claude Code hooks.
  - `detect.ts`: reads waits and questions out of session text.
  - `summarize.ts`: the Haiku card summaries.
  - `setups.ts`: starting sessions in tmux, and plan progress.
  - `actions.ts`: what the buttons do.
  - `brain.ts` and `darrow.ts`: Darrow, the voice and the left column.
  - `away.ts`, `awayEngine.ts` and `report.ts`: away mode and the I'm-back report.
  - `tmux.ts` and `pty.ts`: the terminals. Sessions run in tmux on its own server, `tmux -L dash`.
  - `decisions.ts`: reads the decisions pile (`~/.claude/decisions/{open,answered}/`) and writes the app's and the phone's answers. `bin/decide.cjs` is the command sessions use to file, check and answer questions, and `decide deliver` is the hook that hands each answer to the session that asked.
- `src/renderer/`: the window.
  - `app.tsx`: the board.
  - `components/Card.tsx` and `Parts.tsx`: the session cards.
  - `components/TopBar.tsx`, `DarrowColumn.tsx`, `Orbit.tsx` and `AwayScreen.tsx`.
  - `components/DecisionsDrawer.tsx`: the Decisions drawer (the `D` key), laid out like the To do drawer.
  - `status.ts`: how a card reads its state.
  - `styles/*.css`.
- `src/shared/`: types, and `names.ts`. `displayName()` is the one name shown for a session everywhere.
- Designs and plans: `docs/superpowers/specs/` and `docs/superpowers/plans/`.
- Saved data lives in the app's userData `data.json`: names, setups and summaries.

## How to work here

- **Ask first if it's unclear.** If the request could mean more than one thing, ask which part of the screen they mean. A screenshot helps.
- **Test first.** Write a failing test, then make it pass. Name the test after what the owner asked for, with the date, as the existing tests do.
- **Run tests in small amounts.** Run single test files: `npx vitest run tests/renderer/card.test.tsx`. The whole suite (`npm test`, about 500 tests) is fine to run once before you finish.
- **Check the types** with `npx tsc --noEmit -p .`.
- **Look before saying it's done** whenever you change what the window shows: check it in the real app, or take a screenshot.

**To put a change live:** `npm run dist`, then `npm run swap`.
- `npm run dist` builds into `dist-next/` only; it never touches the running app in `dist/`.
- `npm run swap` waits until `dq status` shows no holds or waiters, moves `dist-next` into `dist`, restarts the app (through launchd if `com.claudeinterface.app` is loaded, otherwise by pid and `open`), checks that exactly one copy runs and holds port 47821, and puts the old build back if not. Sessions survive a restart because they live in tmux, including this one.
- Never `pkill` by pattern, and never write into `dist/` by hand.
- To try UI changes without touching the live app: `npm run dev:safe`. It is a separate copy (`DASH_DEV=1`): its own data folder, tmux server `dash-dev`, no Claude Code hooks, no `dq` files, no phone pushes, "DEV · " notifications.
- `npm run install-login` writes the LaunchAgent (start at login, relaunch after a crash) but does not load it; it prints the `launchctl bootstrap` command.

**Commit to `main` with a short message once tests pass.** The repo has a private GitHub remote (`origin`); do not push unless the owner asks.

## Design rules (owner's)

- Dark and flat: no gradients, glass, glows, pill buttons or emoji.
- One orange accent (`--o: #ff6a2b`), used only for "needs you". Darrow's colour is purple, #8b6cf0.
- Plain words on screen. Never show Claude Code's internal names like `acme-repo-0d`; use `displayName()`.

## Never

- Never type into, answer or approve another session's question box or permission prompt. The app never answers those either.
- Never read, log, show or copy secrets: `~/.claude/.darrow.env`, `~/.claude/sessions/*.key`, tokens or passwords.
- Never edit `~/.claude/settings.json`, `statusline.sh` or `speak-on-stop.sh` without first showing the owner the diff, getting a yes and making a backup.
