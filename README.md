<div align="center">

# hio

**English** | [한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/kangkyunghyun/hio)](https://github.com/kangkyunghyun/hio/releases)

**Hand it off.** Send work from your coding agent to Claude Duet, Muse, or Pickle, and bring the reply back.

[Install](docs/install.md) | [Commands](docs/cli.md) | [Security](SECURITY.md) | [Limitations](docs/limitations.md)

</div>

## Install

macOS only. The hio plugin includes the skill and command for Claude Code and Codex.

**Claude Code**

```text
/plugin marketplace add kangkyunghyun/hio
/plugin install hio@hio
```

**Codex**

Add `kangkyunghyun/hio` with `codex plugin marketplace add`, then install hio from the Plugins Directory. Details and the checkout installer are in [docs/install.md](docs/install.md).

## Use it

Ask your agent: “Hand this off to Duet: compare the free tiers of three weather APIs.” hio sends the request to Duet’s dedicated window and returns its reply as a file.

[![hio demo](assets/demo.gif)](assets/demo.mp4)

Muse and Pickle are optional. They use your main chat only when you name the app or enable it in settings. See [docs/limitations.md](docs/limitations.md).

hio is an independent project and is not affiliated with Anthropic or Meta.

## License

[MIT](LICENSE)
