<div align="center">

# hio

[English](README.md) | **한국어**

[![Release](https://img.shields.io/github/v/release/kangkyunghyun/hio)](https://github.com/kangkyunghyun/hio/releases)

**hio, hand it off.** 코딩 에이전트가 하던 일을 Claude Duet, Muse, Pickle, ChatGPT Dot에 맡기고 답을 돌려받습니다.

[설치](docs/install.md) | [명령](docs/cli.md) | [보안](SECURITY.md) | [한계](docs/limitations.md)

</div>

## 설치

macOS 전용입니다. hio 플러그인 하나에 Claude Code와 Codex용 스킬 및 명령이 들어 있습니다.

**Claude Code**

```text
/plugin marketplace add kangkyunghyun/hio
/plugin install hio@hio
```

**Codex**

`codex plugin marketplace add`로 `kangkyunghyun/hio`를 추가한 뒤 Plugins Directory에서 hio를 설치합니다. 자세한 방법과 저장소 체크아웃 설치는 [docs/install.md](docs/install.md)에 있습니다.

## 사용

에이전트에게 “이거 Duet에 넘겨: 날씨 API 세 곳의 무료 요금제를 비교해 줘”라고 하면 됩니다. hio가 Duet 전용 창에 요청을 보내고 답을 파일로 돌려줍니다.

[![hio 데모](assets/demo.gif)](assets/demo.mp4)

Muse와 Pickle은 선택 기능입니다. 앱 이름을 직접 말하거나 설정에서 켰을 때만 기본 채팅을 씁니다. [한계](docs/limitations.md)를 확인하세요.

**ChatGPT Dot(Dots)**은 기본적으로 꺼져 있습니다. Mac용 ChatGPT에서 Dot을 열고 `~/.config/hio/config`에 `HIO_DOTS_ENABLED=yes`를 설정하세요. 다른 앱으로 전환한 뒤 `hio check --app dots`로 확인하세요. 요청마다 `--app dots`를 지정하고 비밀값과 개인정보는 제외하세요.

**주의** [OpenAI 이용약관](https://openai.com/policies/terms-of-use/)은 출력의 자동 추출을 금지합니다. 답을 자동으로 가져오면 계정이 제한될 수 있습니다. 사람이 직접 한 번에 한 건씩 맡길 때만 Dots를 사용하세요.

hio는 독립 프로젝트이며 Anthropic, Meta, OpenAI와 제휴하지 않습니다.

## 라이선스

[MIT](LICENSE)
