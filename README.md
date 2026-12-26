# Trio Studio

**English** · [Türkçe](README.tr.md)

A Windows desktop app that puts Claude Code, OpenAI Codex and Google Antigravity in one chat. You write a request and Trio picks a tool. The tool works on a separate copy of your project, and the result is written to your files with an undo point.

The interface, code comments and internal docs are in Turkish. Names in the code are in English.

![A finished task: the reply, the new files and a test command waiting for approval](docs/ekran.png)

## What it does

- **Hands work to specialists.** Local rules pick the specialist. The main assistant then splits the work and sets a suitable model and effort; this step uses your quota. It defaults to Opus 5.6 at medium effort, and you can change the model in Settings. Write `@Claude`, `@Codex` or `@Antigravity` to choose the tool yourself, or `@ekip` to run a team.
- **Matches the model and effort to the work.** Chat and docs use a light model, code and reviews a medium one, plans, security and large jobs a heavy one. You can change both before sending.
- **Picks the assistant by task and remaining quota.** An assistant with unused quota gets work too. Code is reviewed by a different assistant than the one that wrote it. A live to-do list ticks off as work finishes.
- **Ready-made workers, your own team.** Build a team from the workers yourself, or let Trio suggest one from your project.
- **Keeps tools out of your project folder.** They work on a copy that leaves out `.env` and other secret files. Trio takes the diff, checks your permission settings and writes the change. You can undo a whole task, one file, or one part of a file.
- **Asks before running commands in your project.** A tool can only request a command. After you answer, the task goes on with the result. Checks such as tests run by themselves only if you approved them for that earlier. Limited permission asks only for high-risk commands, file deletion, push and MCP calls. Full permission can run those without asking too, though your global blocks still apply. You can also make a project read-only.
- **Uses your skills and MCP servers in all three tools.** Trio lists the ones set up in Claude Code, Codex and Antigravity, including those from Claude Code and Antigravity plugins. Pick a skill with `/name`, or let the assistant choose from the ones you switch on in the Extensions (Eklentiler) screen. You can add skills there from a folder or a public GitHub repository. Trio asks before MCP calls unless the project has full permission.
- **Uses the services connected to your Claude account,** such as Gmail, Google Drive or Slack. Only Claude can call them, so a request that names one goes to Claude.
- **Shows how much of your limits is left.** When a limit runs low, Trio moves to a cheaper model or another tool and tells you. You set the thresholds. If a limit runs out and no other tool can take over, the task waits until it resets.
- **Runs tasks in parallel.** It also keeps a memory for each project and finds the files related to a request.
- **Covers the work around the chat.** There is a code editor, a terminal, Git (review, commit, push, pull, branches) and a preview of your local site at desktop, tablet and phone sizes. You can send selected code, a console error or a picture of the page to a tool, and run a command from an answer in the terminal with one click.
- **Can write decisions and measurements to an Obsidian vault.** This follows the author's own vault, so yours needs an `AGENTS.md`, a `Bilgi/Kayıt.md` and a `Projeler` folder.

![Reviewing a change line by line](docs/fark.png)

The app that Codex wrote in the first picture, open in the preview at phone size:

![The preview, showing a small to-do app at phone width](docs/onizleme.png)

## Install

You need 64-bit Windows 11 (Windows 10 should work but is untested) and at least one of [Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://developers.openai.com/codex/cli/) and [Antigravity CLI](https://antigravity.google/docs/cli/install), installed and signed in. The Git screen also needs [Git](https://git-scm.com).

Download `Trio-Studio-Setup-<version>.exe` from the [latest release](https://github.com/muhammeddolan-sketch/trio-studio/releases/latest) and run it. It installs for your Windows account only and does not ask for administrator rights.

**The setup file is not code-signed**, so Windows may warn that it protected your PC. To continue, choose **More info → Run anyway**. Each release lists the SHA-256 of its file. You can also build the setup yourself, as described below.

From 0.7.2 on, the installed app checks GitHub for a new version when it starts and downloads it. From 0.7.4 on, it also checks every few hours while it is open. Press **Güncelle** in the title bar to install right away, or it installs when you close the app. You can turn this off under Ayarlar → Genel → Otomatik güncelle. To update from an older version, run the newer setup over the old one. Chats, settings and backups are in `%APPDATA%\Trio Studio`. Updating and uninstalling both leave that folder alone, so delete it yourself if you want the data gone.

## Run from source

This also needs [Node.js](https://nodejs.org) 24 or newer.

```powershell
git clone https://github.com/muhammeddolan-sketch/trio-studio.git
cd trio-studio
npm install
npm run build
npm start
```

`npm run setup` builds the setup file in `release`. `npm run package` builds only the app, in `release/win-unpacked`.

`npm install` currently reports security warnings. Almost all come from `electron-builder`, which is only used for packaging and is not part of the app. The fixes are in its version 27, which is still in alpha. One is in the app: `semver`, used by the updater. The warning is about parsing version ranges, and the updater only parses and compares single version numbers.

Trio looks for each tool in its default install folder, in `PATH` and in npm's global folder. If one shows as "bulunamadı" (not found), enter the path of its `.exe` or npm `.cmd` file under Ayarlar → Sağlayıcılar ve modeller → Program yolu.

## Before you use it

- **It uses your own accounts.** Trio runs the official, unmodified command-line tools with the sign-in you already have. It does not read their sign-in files or tokens. API keys in your environment are passed to the tools only if you turn that on in Settings. An MCP server you switch on gets the keys in its own definition. If it needs a browser sign-in, Trio keeps that sign-in encrypted on your computer.
- **Your code goes to the providers.** Your request and the project files used for it are sent to that tool's provider, as they are when you use the tool directly.
- **MCP calls cannot be undone.** Undo covers project files only; a sent email stays sent. Every server and account service starts switched off. If you let read-only calls run without asking, Trio relies on what the server says about its own tools.
- **Check the terms of each tool:** [Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://help.openai.com/en/articles/11369540), [Antigravity](https://antigravity.google/terms). Section 6 of Google's terms allows headless use and third-party interfaces, but not using Antigravity as a raw model proxy. Trio runs it headless with its own tools switched off, so read that section and decide for yourself.
- **Codex can read outside the copy.** In our tests its sandbox could not write outside the copy or read `.ssh` and `.gitconfig`. It could read other files, including parts of `C:\Users` and folders on `D:\`.

## Status

Version 0.8.4, a personal project. The automated tests drive the real app, but the tool replies in them are simulated. A smaller set runs the real tools against a simulated model. It checks skills, MCP calls and running out of a limit, and that hooks and servers inside a project do not start by themselves.

With the real models, each of these has been tried once: a small edit per tool, a five-step team task that used all three, a small app written from scratch by Codex in under two minutes, and a question about an image to Claude and to Codex. Longer tasks and calls to an account service such as Gmail have not been tried.

Not built yet: code signing. macOS and Linux are untested.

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
| `npm run test:cli` | Runs the installed tools against a simulated model. Uses no quota |
| `npm run test:live` | One small real task per tool. Uses your quota |

## License

[MIT](LICENSE). Not affiliated with or endorsed by Anthropic, OpenAI or Google.
