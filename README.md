# Trio Studio

**English** · [Türkçe](README.tr.md)

A Windows desktop app that puts Claude Code, OpenAI Codex and Google Antigravity in one chat. You write a request and Trio picks a tool. The tool works on a separate copy of your project, and the result is written to your files with an undo point.

The interface, code comments and internal docs are in Turkish. Names in the code are in English.

![A finished task: the reply, the changed file and the undo button](docs/ekran.png)

## What it does

- **Picks one tool per request.** Routing uses local rules, so it costs no quota. Write `@Claude`, `@Codex` or `@Antigravity` to choose yourself, or `@ekip` to run a team.
- **Keeps tools out of your project folder.** They work on a copy that leaves out `.env` and other secret files. Trio takes the diff, checks your permission settings and writes the change. You can undo a whole task, one file, or one part of a file.
- **Asks before running commands in your project.** A tool can only request a command. Checks such as tests run by themselves only if you approved them for that earlier.
- **Shows how much of your limits is left.** When a limit runs low, Trio moves to a cheaper model or another tool and tells you. You set the thresholds.
- **Runs tasks in parallel.** It also keeps a memory for each project, finds the files related to a request, and has a terminal.

![Reviewing a change line by line](docs/fark.png)

## Requirements

- Windows 11, 64-bit. Windows 10 should work but is untested
- [Node.js](https://nodejs.org) 24 or newer
- At least one of [Claude Code](https://code.claude.com/docs), [Codex](https://github.com/openai/codex) and [Antigravity CLI](https://antigravity.google/docs/cli), installed and signed in

## Run it

```powershell
git clone https://github.com/muhammeddolan-sketch/trio-studio.git
cd trio-studio
npm install
npm run build
npm start
```

`npm run package` builds a standalone app in `release/win-unpacked`. There is no installer or ready-made download yet.

`npm install` currently reports security warnings. They all come from `electron-builder`, which is only used for packaging and is not part of the app. The fixes are in its version 27, which is still in alpha.

Trio looks for each tool in its default install folder and in `PATH`. If one shows as "kurulu değil" (not installed), enter the path of its `.exe` under Ayarlar → Sağlayıcılar ve modeller → Program yolu. The `.cmd` files that npm creates do not work there.

## Before you use it

- **It uses your own accounts.** Trio runs the official, unmodified command-line tools with the sign-in you already have. It does not read sign-in files or tokens. API keys in your environment are passed to the tools only if you turn that on in Settings.
- **Your code goes to the providers.** Your request and the project files used for it are sent to that tool's provider, as they are when you use the tool directly.
- **Check the terms of each tool:** [Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://help.openai.com/en/articles/11369540), [Antigravity](https://antigravity.google/terms). Section 6 of Google's terms allows headless use and third-party interfaces, but not using Antigravity as a raw model proxy. Trio runs it headless with its own tools switched off, so read that section and decide for yourself.
- **Codex can read outside the copy.** In our tests its sandbox could not write outside the copy or read `.ssh` and `.gitconfig`. It could read other files, including parts of `C:\Users` and folders on `D:\`.

## Status

Version 0.4.0, a personal project. The automated tests drive the real app, but the tool replies in them are simulated. With the real tools, only one small edit each has been tried so far. Teams, long tasks and running out of quota have not.

Not built yet: Git, code editor, web preview and Obsidian screens, an installer, code signing. macOS and Linux are untested.

## Change it

Fork it and change whatever you like. These files are in Turkish and work for coding agents too:

- [AGENTS.md](AGENTS.md): commands and code rules
- [docs/MIMARI.md](docs/MIMARI.md): architecture and the reasons behind it
- [DESIGN.md](DESIGN.md): colors, spacing, motion
- [TASKS.md](TASKS.md): what is done and what is left

| Command | What it does |
|---|---|
| `npm run check` | Type check and core tests |
| `npm run test:e2e` | Drives the built app with simulated tools |
| `npm run test:live` | One small real task per tool. Uses your quota |

## License

[MIT](LICENSE). Not affiliated with or endorsed by Anthropic, OpenAI or Google.
