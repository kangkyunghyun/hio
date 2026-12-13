<div align="center">

# hio

**English** | [한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/kangkyunghyun/hio)](https://github.com/kangkyunghyun/hio/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)](docs/support.md) [![CI](https://img.shields.io/github/actions/workflow/status/kangkyunghyun/hio/ci.yml?branch=main&label=CI)](https://github.com/kangkyunghyun/hio/actions/workflows/ci.yml)

**hio, hand it off.** Hand tasks from your coding agent to personal agent apps like Claude Duet.

[![hio demo](assets/demo.gif)](assets/demo.mp4)

[Quick start](#quick-start) | [Commands](docs/cli.md) | [Security](SECURITY.md)

</div>

You ask your coding agent (Claude Code, Codex, Antigravity, and others) to "hand this off to Duet". The agent runs `hio`, and:

- **Your main conversation stays clean.** The request goes into a dedicated conversation window of the app, not the one you use.
- **Nothing is sent twice.** It never resends a request on its own, and sends nothing while a setup step is missing.
- **The reply comes back as a file.** It waits for the reply, saves it locally, and gives it to your agent.

## Quick start

```bash
git clone https://github.com/kangkyunghyun/hio ~/.hio && ~/.hio/install.sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
```

The installer links the `hio` command into `~/.local/bin` (not on the default macOS PATH, hence the second line) and the skill into every coding agent it finds. It never overwrites anything. Other ways (Claude Code plugin, `npx skills`, Gemini extension) and options are in [docs/install.md](docs/install.md).

Then get Duet ready:

1. Open Claude Duet and sign in.
2. Create a channel named `hand-it-off` in the Duet sidebar.
3. Turn on Accessibility for the app that runs your agent (System Settings > Privacy & Security > Accessibility), and allow it to control System Events when macOS asks.
4. Run `hio check --app duet`.

You do not need to remember the details: `check`, and every command that would send something, lists only the steps still missing, in order, and sends nothing until they are done.

## Coming from hand-it-off

hio was called hand-it-off before, and existing installs keep working:

- `hand-it-off` still runs `hio` with the same arguments and prints one line saying so. It will be removed in a later release.
- `HAND_IT_OFF_*` settings still work. If both names are set, `HIO_*` wins.
- The first run moves `~/.config/hand-it-off/config` and `~/.local/share/hand-it-off` to `~/.config/hio/config` and `~/.local/share/hio`, unless the new paths already exist. If the move fails, the old files stay where they are and are used.
- The Duet channel is still `hand-it-off` by default, so the channel you made keeps working.
- If you installed with `install.sh`, run `~/.hand-it-off/update.sh`, then `~/.hand-it-off/install.sh` once. It links the skill and the command as `hio` and removes the old skill links. The old GitHub address redirects here.

## Use

Ask your agent: "Hand this off to Duet: compare the free tiers of three public weather APIs." Or run it yourself:

```bash
echo "Compare the free tiers of three public weather APIs. Table with limits and links." | hio ask --app duet
```

The reply is printed and saved to `~/.local/share/hio/outbox/<id>.md`. Commands, exit codes, and settings: [docs/cli.md](docs/cli.md).

To hand a task over without waiting for the reply, use `new` and `post`: `echo "..." | hio new` prints an id, `hio post <id>` sends it and returns. `hio wait <id>` fetches the reply later.

## Muse (opt-in, uses your main chat)

Muse by Meta has no conversation that hio could have to itself, so with `--app muse` hio **types into your main Muse chat and reads that chat**. It does so only when you choose Muse:

- **For one request**, name Muse: say "ask Muse" or "hand this to Muse" to your coding agent, and it runs `hio ask --app muse`. Naming Muse with `--app muse` on the command line allows that one request (and reading its reply with `hio wait`), with no setting.
- **For every request**, turn it on in the config file:

```bash
echo 'HIO_MUSE_MAIN_CHAT=yes' >> ~/.config/hio/config
hio check --app muse
```

A request that does not name Muse never goes to Muse. Setting `HIO_APP=muse` alone does not allow it either.

What it does there:

- **Reading.** It reads the chat through Accessibility, without clicking or scrolling. It looks only at its own request (a line `[hio request <id>-<n>]`) and the reply Muse writes after it. Everything before the request is dropped in code and never saved, printed, or logged. Other Muse messages after it (a "working on it" note, notifications) are skipped too.
- **Sending.** Muse's input box cannot be filled through Accessibility. By default (`HIO_MUSE_SEND=keys`) Muse stays where it is: hio sends the whole request to Muse's process as one keyboard event carrying the text, so nothing reaches the app you are using, and the pointer and the clipboard are not used. The text lands only if Muse's input box has the focus inside Muse, which it keeps after a click in the box, also while Muse is in the background. Before each key, hio checks where it would land: the caret Muse's page reports must be in the input box, else no key is sent. hio then reads the box back and presses Return the same way only if the box holds exactly the request and Muse is still not in front. In live runs, typing took 0.15 to 0.3 s.
  - The same send switches to the paste way below if the caret is not in the box, if the box does not show the text within 1.5 s, if what landed is only the start of the request (hio deletes it first), if Muse's window shows another text field or a sheet, or if the request has quotes, `--`, or two spaces in a row (Muse may change those as they are typed), starts with a line break or a tab, or is very long.
  - hio deletes text from the box only if it is exactly what hio typed, or its start. Anything else (for example the request with characters Muse changed) is left in the box, nothing is sent, and hio says so. Text that lands late is deleted the same way, and then nothing is pasted. So the first send after Muse starts, or after you click somewhere else in Muse, brings Muse to the front once; its click leaves the focus in the box for the next sends.
  - The key events carry the window's number in a field that macOS does not document, and one event carries the whole text, which is not documented either. A macOS or Muse update may stop this from working; sends then take the paste way.
  - `outbox/<id>.sent` records the way (`way=keys`, `way=paste`, or `way=paste-after-keys` with `switched=<reason>`) and how many chat messages carry the request line after Return (`messages=1`).
- **The paste way** (always with `HIO_MUSE_SEND=paste`, else when the key way cannot be used). hio brings Muse to the front for about two seconds (2.1 to 2.2 s in three dry runs), clicks the middle of the input box, pastes the request, reads the box back right before Return, and presses Return only if the box carries this request line exactly once and no other. Then it puts back the app that was in front, the pointer position, and the clipboard (every item and type).
  - It starts only when Muse is not the frontmost app, the input box is empty, and the keyboard and mouse have been idle for 2 seconds.
  - Keys you type during that time can still land in Muse. If hio notices input after its own, it clears the box and does not send.
- `HIO_MUSE_SEND` must be exactly `keys` (the default when it is not set) or `paste`; any other value, an empty one too, refuses.
- **Results.** Muse shows replies formatted, so hio rebuilds the Markdown from the screen: headings, lists, tables, and code blocks come back with their lines, columns, and indentation, while bold and italics are lost and a link comes back as `text (address)`. Muse also shows some characters typographically (`---` as `—`, some straight quotes as curly ones), and hio reads them as shown.

## Pickle (opt-in, uses your main chat)

Pickle has no conversation that hio could have to itself, so with `--app pickle` hio **types into your main Pickle chat (기본 채팅) and reads that chat**. It does so only when you choose Pickle:

- **For one request**, name Pickle: say "ask Pickle" or "hand this to Pickle" to your coding agent, and it runs `hio ask --app pickle`. Naming Pickle with `--app pickle` on the command line allows that one request (and reading its reply with `hio wait`), with no setting.
- **For every request**, turn it on in the config file:

```bash
echo 'HIO_PICKLE_MAIN_CHAT=yes' >> ~/.config/hio/config
hio check --app pickle
```

Only the exact value `yes` turns it on. A request that does not name Pickle never goes to Pickle, and `HIO_APP=pickle` alone does not allow it. What it does there:

- **Sending.** hio puts the request into the input box through Accessibility and presses the Send button next to the box. Pickle is not brought to the front, and the keyboard, the pointer, and the clipboard are not used, so nothing you type elsewhere lands in Pickle. It starts only when Pickle is not the frontmost app, the main chat is the one shown, the input box is empty, and Pickle's window is not minimized. Right before pressing, it checks again that Pickle is still not in front and the box holds exactly the request. Return is never used (it does not send in Pickle).
- **While the reply is awaited.** Pickle does not bring a reply in while its window is covered by other windows and it is not the frontmost app. So while the reply is still missing, hio minimizes Pickle's window and restores it: the window then shows on top of your other windows, while Pickle stays in the background and the keyboard stays where it was. This happens at the first read after the send, then at most every 2 minutes, at most 15 times per request, and stops once the reply is there; `outbox/<id>.read` records how many times (`refresh=`). In the live runs, once was enough. A window you minimized is never restored: hio says so and keeps waiting.
- **The earlier way.** `HIO_PICKLE_SEND=paste` brings Pickle to the front for about two seconds, clicks the input box, pastes the request through the clipboard, and puts back the front app, the pointer, and the clipboard, as hio 0.3.0 did. The value must be exactly `ax` (the default) or `paste`; any other value refuses.
- **Reading.** It reads the chat without clicking or scrolling. It looks only at its own request (a line `[hio request <id>-<n>]`) and the reply Pickle writes after it. Everything before the request, such as mail summaries, is dropped in code and never saved, printed, or logged. Other messages after it are skipped too.
- **Results.** Pickle shows replies formatted; hio rebuilds Markdown from the fonts it draws with: headings, bold, italics, inline code, tables, and code blocks come back, and a link comes back as `text (address)`. Heading levels are guessed from the font size, so a `#` title can come back as `##` and a `###` heading as a bold line. List bullets, numbers, and nesting (indentation) and a code block's language label are lost; the items themselves come back as plain lines.
- **What Pickle does.** The request asks Pickle to answer only in the chat and not to send, reply to, forward, delete, or archive mail, or change calendar events, contacts, or tasks. hio cannot enforce that; Pickle decides.

## Supported

macOS only.

| Target app | Status |
|---|---|
| Claude Duet | supported |
| Muse by Meta | opt-in, uses your main chat ([details](#muse-opt-in-uses-your-main-chat)) |
| Pickle | opt-in, uses your main chat ([details](#pickle-opt-in-uses-your-main-chat)) |

| Coding agent | Status |
|---|---|
| Claude Code, Codex, Antigravity CLI | tested |
| Gemini CLI, Grok Build | documented, not tested |
| GitHub Copilot CLI | planned |

Skill folders, docs, and what was tested: [docs/support.md](docs/support.md).

## Security

- hio drives the app through macOS Accessibility, so the app that runs it can control other apps. Grant that only to apps you trust.
- For Duet, it types only into the app's dedicated window, presses only that window's own Send button, reads only the one tagged reply, and never sends a request twice on its own.
- Muse and Pickle are exceptions you choose yourself: for one request by naming the app (`--app muse`, `--app pickle`), or for every request with a setting (`HIO_MUSE_MAIN_CHAT=yes`, `HIO_PICKLE_MAIN_CHAT=yes`). Then hio types into that app's main chat. For Muse, a send stays in the background (key events to Muse only) when Muse's input box has the focus inside Muse; otherwise it brings Muse to the front for about two seconds and uses the clipboard, which is put back afterwards. For Pickle, the request goes in through Accessibility without bringing Pickle to the front; while the reply is awaited, Pickle's window may be minimized and restored, so it shows on top of other windows. It reads only its own request and the reply after it, and drops everything before the request.
- An app like Duet can act in your name through its own connectors (for example, email). hio does not limit what the app does.

Details and a Claude Code allow list: [SECURITY.md](SECURITY.md).

## Limitations

- macOS only.
- Duet was tested with Korean UI only; English UI is untested. Muse was tested with Korean UI only.
- To read a reply longer than the window, hio scrolls the dedicated window's message list (never the main window) and leaves it scrolled to the bottom.

More: [docs/limitations.md](docs/limitations.md).

## Roadmap and development

Next: an MCP server and a listing in the official Claude Code plugin directory. To work on hio or add an app, see [AGENTS.md](AGENTS.md) and [docs/adapters.md](docs/adapters.md).

## Disclaimer

hio is an independent project. It is not affiliated with, endorsed by, or sponsored by Anthropic or Meta. Claude Duet and Muse are named only as the apps it works with; their names belong to their owners.

## License

[MIT](LICENSE)
