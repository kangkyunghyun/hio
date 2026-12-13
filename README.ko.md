<div align="center">

# hio

[English](README.md) | **한국어**

[![Release](https://img.shields.io/github/v/release/kangkyunghyun/hio)](https://github.com/kangkyunghyun/hio/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)](docs/support.md) [![CI](https://img.shields.io/github/actions/workflow/status/kangkyunghyun/hio/ci.yml?branch=main&label=CI)](https://github.com/kangkyunghyun/hio/actions/workflows/ci.yml)

**hio, hand it off.** 코딩 에이전트가 하던 일을 Claude Duet 같은 개인 에이전트 앱에 넘겨 줍니다.

[![hio 데모](assets/demo.gif)](assets/demo.mp4)

[빠른 시작](#빠른-시작) | [명령](docs/cli.md) | [보안](SECURITY.md)

</div>

코딩 에이전트(Claude Code, Codex, Antigravity 등)에게 "이거 Duet에 넘겨"라고 하면 에이전트가 `hio`를 실행합니다.

- **메인 대화는 그대로입니다.** 요청은 평소 쓰는 대화가 아니라 앱의 전용 대화 창에 들어갑니다.
- **두 번 보내지 않습니다.** 스스로 요청을 다시 보내지 않고, 준비 단계가 하나라도 빠져 있으면 아무것도 보내지 않습니다.
- **답장은 파일로 돌아옵니다.** 답장을 기다렸다가 로컬에 저장하고 에이전트에게 돌려줍니다.

## 빠른 시작

```bash
git clone https://github.com/kangkyunghyun/hio ~/.hio && ~/.hio/install.sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
```

설치 스크립트는 `hio` 명령을 `~/.local/bin`에 링크하고, 찾은 코딩 에이전트마다 스킬을 링크합니다. `~/.local/bin`은 macOS 기본 PATH에 없어서 둘째 줄이 필요합니다. 이미 있는 것은 덮어쓰지 않습니다. 다른 설치 방법(Claude Code 플러그인, `npx skills`, Gemini 확장)과 옵션은 [docs/install.md](docs/install.md)에 있습니다.

이어서 Duet을 준비합니다.

1. Claude Duet을 열고 로그인합니다.
2. Duet 사이드바에서 `hand-it-off`라는 채널을 만듭니다.
3. 에이전트를 돌리는 앱에 손쉬운 사용 권한을 켭니다(시스템 설정 > 개인정보 보호 및 보안 > 손쉬운 사용). macOS가 System Events 제어를 물으면 허용합니다.
4. `hio check --app duet`을 실행합니다.

세부 사항은 외우지 않아도 됩니다. `check`와 무언가를 보내는 모든 명령이 아직 빠진 단계만 순서대로 알려 주고, 다 될 때까지 아무것도 보내지 않습니다.

## hand-it-off에서 옮겨 오는 경우

hio의 예전 이름은 hand-it-off이고, 이미 설치한 것은 그대로 동작합니다.

- `hand-it-off` 명령은 같은 인자로 `hio`를 실행하고, 그렇다고 한 줄 알려 줍니다. 이 이름은 나중 릴리스에서 없앱니다.
- `HAND_IT_OFF_*` 설정도 그대로 읽습니다. 두 이름이 다 있으면 `HIO_*`가 이깁니다.
- 처음 실행할 때 `~/.config/hand-it-off/config`와 `~/.local/share/hand-it-off`를 `~/.config/hio/config`와 `~/.local/share/hio`로 옮깁니다. 새 경로가 이미 있으면 옮기지 않습니다. 옮기다 실패하면 옛 파일은 그 자리에 두고 그것을 씁니다.
- Duet 채널 기본값은 여전히 `hand-it-off`라서 만들어 둔 채널을 그대로 씁니다.
- `install.sh`로 설치했다면 `~/.hand-it-off/update.sh`를 실행한 뒤 `~/.hand-it-off/install.sh`를 한 번 실행합니다. 스킬과 명령을 `hio` 이름으로 링크하고 옛 스킬 링크를 지웁니다. 옛 GitHub 주소는 새 주소로 넘어옵니다.

## 쓰는 법

에이전트에게 "이거 Duet에 넘겨: 공개 날씨 API 세 곳의 무료 요금제를 비교해 줘"라고 하면 됩니다. 직접 실행해도 됩니다.

```bash
echo "Compare the free tiers of three public weather APIs. Table with limits and links." | hio ask --app duet
```

답장은 화면에 나오고 `~/.local/share/hio/outbox/<id>.md`에 저장됩니다. 명령, 종료 코드, 설정은 [docs/cli.md](docs/cli.md)에 있습니다.

답을 기다리지 않고 맡기기만 하려면 `new`와 `post`를 씁니다. `echo "..." | hio new`가 id를 출력하고, `hio post <id>`는 보내고 바로 끝납니다. 답은 나중에 `hio wait <id>`로 받아 옵니다.

## Muse (직접 고를 때만, 기본 채팅을 씀)

Meta의 Muse에는 hio만 쓸 수 있는 대화가 따로 없습니다. 그래서 `--app muse`는 **사용자의 Muse 기본 채팅에 입력하고 그 채팅을 읽습니다**. 사용자가 Muse를 고를 때만 동작합니다.

- **요청 하나만**: Muse를 지정합니다. 코딩 에이전트에 "Muse에 맡겨", "ask Muse"처럼 말하면 에이전트가 `hio ask --app muse`를 실행합니다. 명령줄에서 `--app muse`로 Muse를 지정하면 설정 없이 그 요청 하나(와 `hio wait`로 그 답을 읽는 일)만 허용됩니다.
- **모든 요청**: 설정 파일에서 켭니다.

```bash
echo 'HIO_MUSE_MAIN_CHAT=yes' >> ~/.config/hio/config
hio check --app muse
```

Muse를 지정하지 않은 요청은 Muse로 가지 않습니다. `HIO_APP=muse`만 설정해서는 허용되지 않습니다.

그 채팅에서 하는 일은 이렇습니다.

- **읽기.** 손쉬운 사용(Accessibility)으로 채팅을 읽고, 클릭이나 스크롤은 하지 않습니다. 자기 요청(`[hio request <id>-<n>]` 줄)과 그 뒤에 Muse가 쓴 답만 봅니다. 요청 앞의 메시지는 코드에서 버리고 저장, 출력, 기록하지 않습니다. 요청 뒤에 온 다른 Muse 메시지("진행하고 있어요" 같은 안내, 알림)도 건너뜁니다.
- **보내기.** Muse 입력창은 손쉬운 사용으로 채울 수 없습니다. 기본값(`HIO_MUSE_SEND=keys`)에서는 Muse를 그 자리에 둡니다. 요청 전체를 글자를 실은 키보드 이벤트 하나로 Muse 프로세스에만 보내므로, 지금 쓰는 앱에는 아무것도 가지 않고 포인터와 클립보드도 쓰지 않습니다. 글자는 Muse 안에서 입력창에 포커스가 있을 때만 들어갑니다. 입력창을 한 번 클릭하면 Muse가 뒤로 가도 포커스가 남습니다. hio는 키를 보낼 때마다 먼저 그 키가 들어갈 곳을 확인합니다. Muse 화면이 알려 주는 캐럿이 입력창 안에 없으면 키를 보내지 않습니다. hio는 입력창 내용을 다시 읽어 요청과 정확히 같고 Muse가 여전히 맨 앞이 아닐 때만 같은 방식으로 Return을 누릅니다. 실측에서 입력에 0.15~0.3초가 걸렸습니다.
  - 캐럿이 입력창에 없거나, 1.5초 안에 입력창에 글자가 보이지 않거나, 요청의 앞부분만 들어갔거나(hio가 먼저 지웁니다), Muse 창에 다른 입력칸이나 시트가 있거나, 요청에 따옴표, `--`, 연속된 공백 두 칸이 있거나(입력하는 동안 Muse가 바꿀 수 있음), 요청이 줄바꿈이나 탭으로 시작하거나 아주 길면 같은 보내기 안에서 아래 붙여넣기 방식으로 넘어갑니다.
  - hio는 입력창의 글이 자기가 넣은 글과 정확히 같거나 그 앞부분일 때만 지웁니다. 그 밖의 글(예: Muse가 일부 문자를 바꾼 요청)은 그대로 두고 보내지 않으며 그렇다고 알립니다. 늦게 들어온 글도 같은 규칙으로 지우고, 그때는 붙여넣지 않습니다. 그래서 Muse를 새로 켠 뒤나 Muse의 다른 곳을 누른 뒤 첫 보내기는 Muse를 한 번 앞으로 가져옵니다. 그때 한 클릭이 입력창에 포커스를 남기므로 다음 보내기부터는 다시 뒤에서 보냅니다.
  - 키 이벤트에는 macOS 문서에 없는 필드로 창 번호를 싣고, 이벤트 하나에 글 전체를 싣는 것도 문서화된 동작이 아닙니다. macOS나 Muse 업데이트로 동작하지 않게 될 수 있고, 그러면 붙여넣기 방식으로 보냅니다.
  - `outbox/<id>.sent`에 쓴 방식(`way=keys`, `way=paste`, 또는 넘어간 이유 `switched=<이유>`와 함께 `way=paste-after-keys`)과 Return 뒤 요청 줄이 있는 메시지 수(`messages=1`)를 남깁니다.
- **붙여넣기 방식**(`HIO_MUSE_SEND=paste`이면 늘, 아니면 키 방식을 못 쓸 때). Muse를 2초쯤 맨 앞으로 가져와(시험 실행 세 번 2.1~2.2초) 입력창 가운데를 클릭하고, 요청을 붙여넣고, Return 바로 전에 입력창을 다시 읽어 이번 요청 줄이 정확히 한 번 있고 다른 요청 줄이 없을 때만 Return을 누릅니다. 그런 다음 원래 앞에 있던 앱, 포인터 위치, 클립보드(모든 항목과 형식)를 되돌립니다.
  - Muse가 맨 앞 앱이 아니고, 입력창이 비어 있고, 키보드와 마우스 입력이 2초 동안 없을 때만 시작합니다.
  - 그동안 친 키는 Muse로 갈 수 있습니다. hio가 자기 입력 뒤의 사용자 입력을 알아채면 입력창을 비우고 보내지 않습니다.
- `HIO_MUSE_SEND` 값은 정확히 `keys`(설정하지 않았을 때의 기본값)나 `paste`여야 합니다. 빈 값을 포함해 다른 값이면 보내지 않습니다.
- **결과.** Muse는 답을 서식이 적용된 모양으로 보여 주므로, hio가 화면에서 마크다운을 다시 만듭니다. 제목, 목록, 표, 코드 블록은 줄, 열, 들여쓰기까지 돌아오고, 굵게와 기울임은 사라지며 링크는 `글자 (주소)` 꼴로 돌아옵니다. Muse가 일부 문자를 다르게 보여 주는 경우(`---`를 `—`로, 곧은따옴표 일부를 둥근따옴표로)에는 보이는 대로 읽습니다.

## Pickle (직접 고를 때만, 기본 채팅을 씀)

Pickle에는 hio만 쓸 수 있는 대화가 따로 없습니다. 그래서 `--app pickle`은 **사용자의 Pickle 기본 채팅에 입력하고 그 채팅을 읽습니다**. 사용자가 Pickle을 고를 때만 동작합니다.

- **요청 하나만**: Pickle을 지정합니다. 코딩 에이전트에 "Pickle에 맡겨", "ask Pickle"처럼 말하면 에이전트가 `hio ask --app pickle`을 실행합니다. 명령줄에서 `--app pickle`로 Pickle을 지정하면 설정 없이 그 요청 하나(와 `hio wait`로 그 답을 읽는 일)만 허용됩니다.
- **모든 요청**: 설정 파일에서 켭니다.

```bash
echo 'HIO_PICKLE_MAIN_CHAT=yes' >> ~/.config/hio/config
hio check --app pickle
```

설정은 정확히 `yes`일 때만 켜집니다. Pickle을 지정하지 않은 요청은 Pickle로 가지 않고, `HIO_APP=pickle`만 설정해서는 허용되지 않습니다. 그 채팅에서 하는 일은 이렇습니다.

- **보내기.** 손쉬운 사용으로 입력창에 요청을 넣고 입력창 옆 보내기 버튼을 누릅니다. Pickle을 앞으로 가져오지 않고 키보드, 포인터, 클립보드도 쓰지 않으므로, 다른 곳에서 치는 글이 Pickle로 가지 않습니다. Pickle이 맨 앞 앱이 아니고, 기본 채팅이 열려 있고, 입력창이 비어 있고, Pickle 창이 최소화되어 있지 않을 때만 시작합니다. 누르기 직전에 Pickle이 여전히 앞에 없는지, 입력창에 요청이 그대로 있는지 다시 확인합니다. Return은 쓰지 않습니다(Pickle에서 Return은 보내기가 아닙니다).
- **답을 기다리는 동안.** Pickle은 창이 다른 창에 가려져 있고 맨 앞 앱이 아니면 답을 가져오지 않습니다. 그래서 답이 아직 없으면 hio가 Pickle 창을 최소화했다가 되살립니다. 그러면 창이 다른 창 위에 보이고, Pickle은 뒤에 있는 채로 남으며 키보드도 그대로입니다. 보낸 뒤 첫 읽기에서 한 번, 그 뒤로는 2분에 한 번 이하, 요청 하나에 15번까지 하고, 답이 오면 멈춥니다. 몇 번 했는지는 `outbox/<id>.read`에 남습니다(`refresh=`). 실측에서는 한 번으로 충분했습니다. 사용자가 최소화해 둔 창은 되살리지 않고, 그 사실을 알린 뒤 계속 기다립니다.
- **이전 방식.** `HIO_PICKLE_SEND=paste`로 두면 hio 0.3.0처럼 Pickle을 2초쯤 앞으로 가져와 입력창을 클릭하고 클립보드로 붙여넣은 뒤, 앞에 있던 앱, 포인터, 클립보드를 되돌립니다. 값은 정확히 `ax`(기본값)나 `paste`여야 하고, 다른 값이면 보내지 않습니다.
- **읽기.** 클릭이나 스크롤 없이 채팅을 읽습니다. 자기 요청(`[hio request <id>-<n>]` 줄)과 그 뒤에 Pickle이 쓴 답만 봅니다. 요청 앞의 메시지(메일 요약 등)는 코드에서 버리고 저장, 출력, 기록하지 않습니다. 요청 뒤의 다른 메시지도 건너뜁니다.
- **결과.** Pickle은 답을 서식이 적용된 모양으로 보여 주므로, hio가 화면의 글꼴 정보로 마크다운을 다시 만듭니다. 제목, 굵게, 기울임, 인라인 코드, 표, 코드 블록은 돌아오고, 링크는 `글자 (주소)` 꼴로 돌아옵니다. 제목 단계는 글꼴 크기로 짐작하므로 `#` 제목이 `##`로, `###` 제목이 굵은 줄로 돌아올 수 있습니다. 목록의 글머리표와 번호, 중첩(들여쓰기), 코드 블록의 언어 표시는 사라지고, 항목 내용은 일반 줄로 돌아옵니다.
- **Pickle이 하는 일.** 요청문은 Pickle에게 채팅으로만 답하고, 메일을 보내거나 답장, 전달, 삭제, 보관하지 말고, 일정, 연락처, 할 일을 바꾸지 말라고 적습니다. hio가 이를 막을 수는 없고, 정하는 것은 Pickle입니다.

## 지원 범위

macOS 전용입니다.

| 대상 앱 | 상태 |
|---|---|
| Claude Duet | 지원 |
| Muse(Meta) | 요청에서 고르거나 설정으로 켜며 기본 채팅을 씀 ([자세히](#muse-직접-고를-때만-기본-채팅을-씀)) |
| Pickle | 요청에서 고르거나 설정으로 켜며 기본 채팅을 씀 ([자세히](#pickle-직접-고를-때만-기본-채팅을-씀)) |

| 코딩 에이전트 | 상태 |
|---|---|
| Claude Code, Codex, Antigravity CLI | 실행 확인 |
| Gemini CLI, Grok Build | 문서만 확인 |
| GitHub Copilot CLI | 예정 |

스킬 폴더, 공식 문서, 확인한 범위는 [docs/support.md](docs/support.md)에 있습니다.

## 보안

- hio는 macOS 손쉬운 사용으로 앱을 조작합니다. 그래서 실행하는 앱이 다른 앱을 조작할 수 있게 되니, 믿는 앱에만 권한을 줍니다.
- Duet에서는 앱의 전용 창에만 입력하고 그 창의 보내기 버튼만 누르며, 태그가 붙은 답장 하나만 읽습니다. 같은 요청을 스스로 두 번 보내지 않습니다.
- Muse와 Pickle은 사용자가 직접 고르는 예외입니다. 요청 하나는 앱을 지정해서(`--app muse`, `--app pickle`), 모든 요청은 설정으로(`HIO_MUSE_MAIN_CHAT=yes`, `HIO_PICKLE_MAIN_CHAT=yes`) 고릅니다. 그러면 hio가 그 앱의 기본 채팅에 입력합니다. Muse는 Muse 안에서 입력창에 포커스가 있으면 뒤에 둔 채(키 이벤트를 Muse에만 보냄) 보내고, 아니면 2초쯤 맨 앞으로 가져와 클립보드를 쓰며, 클립보드는 끝나고 되돌립니다. Pickle은 앞으로 가져오지 않고 손쉬운 사용으로 요청을 넣습니다. 답을 기다리는 동안 Pickle 창이 최소화됐다가 되살아나 다른 창 위에 보일 수 있습니다. 자기 요청과 그 뒤의 답만 읽고, 요청 앞의 메시지는 버립니다.
- Duet 같은 앱은 자기 커넥터로 사용자 이름으로 메일 보내기 같은 일을 할 수 있습니다. hio는 앱 안에서 하는 일을 제한하지 않습니다.

자세한 내용과 Claude Code 허용 목록 예시는 [SECURITY.md](SECURITY.md)에 있습니다.

## 한계

- macOS 전용입니다.
- Duet은 한국어 UI에서만 시험했고 영어 UI는 시험하지 않았습니다. Muse도 한국어 UI에서만 시험했습니다.
- 창보다 긴 답장은 전용 창의 메시지 목록을 스크롤해서 읽고(메인 창은 건드리지 않음), 다 읽은 뒤 목록을 맨 아래로 내려 둡니다.

나머지는 [docs/limitations.md](docs/limitations.md)에 있습니다.

## 앞으로 할 일과 개발

다음은 MCP 서버와 Claude Code 공식 플러그인 디렉터리 등재입니다. 기여하거나 앱을 더하려면 [AGENTS.md](AGENTS.md)와 [docs/adapters.md](docs/adapters.md)를 봅니다.

## 고지

hio는 독립 프로젝트이며 Anthropic, Meta와 제휴, 보증, 후원 관계가 없습니다. Claude Duet과 Muse는 함께 쓰는 앱의 이름으로만 적었고, 이름의 권리는 각 소유자에게 있습니다.

## 라이선스

[MIT](LICENSE)
