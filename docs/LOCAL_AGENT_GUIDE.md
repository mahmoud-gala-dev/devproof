# Local agent guide

The local agent is the only part of DevProof that touches your machine. It is a separate CLI process; the server never gets shell access to your computer.

## Install and pair

```bash
pnpm --filter @devproof/local-agent build
node apps/local-agent/dist/index.js pair --server http://localhost:4000 --code ABCDEFGH
```

Get the code from the dashboard: **Local Agents -> Pair agent**. Codes are 8 characters, single use, and expire after 15 minutes. The pairing response is stored in `~/.devproof/agent.json` with mode `0600`; set `DEVPROOF_HOME` to keep it elsewhere.

## Commands

| Command | What it does |
| --- | --- |
| `pair --server <url> --code <code> [--name <label>]` | Exchange a pairing code for a credential |
| `start [--once]` | Heartbeat loop: report health, claim a job, execute it, report the outcome |
| `status` | Show the paired identity and the last execution (credential redacted) |
| `folders` | List the folders this agent is authorized to touch |
| `history [--limit n]` | Local execution history (`~/.devproof/history.jsonl`) |
| `revoke-local` | Where to revoke and what to delete |

## Security model

- **Authorized folders only.** Every path is resolved with `realpath` and must sit inside a folder the user authorized in the dashboard. Symlinks are resolved first, so a link inside a project cannot point outside it.
- **No arbitrary commands.** The server can only send one of the registered job types. Payloads are strict Zod objects: an extra field such as `command` fails validation and the job is reported BLOCKED.
- **No secrets.** `.env*`, `*.pem`, `id_rsa*`, `.npmrc`, `.git-credentials`, `.git/` and `node_modules/` are refused by the path guard before any read.
- **Destructive work needs approval.** Operations marked destructive refuse to run without an approval flag; they report BLOCKED instead.
- **Nothing runs silently.** A job the agent cannot execute is reported BLOCKED with a machine-readable reason. A blocked job is stored as failed, never as completed.
- **Credentials are never logged.** The token is printed redacted (`qZzb...0s`) and the file is `0600`.

## Network interruptions

The HTTP client retries transport errors and 5xx responses with exponential backoff (0.5s, 1s, 2s, up to 30s). A 4xx is a decision, not a hiccup, so it is not retried. The agent keeps a local history file, so an outage does not lose what it already did.

## Current operation support

| Job type | Status |
| --- | --- |
| PROJECT_ANALYSIS | Registry entry and payload validation exist; the handler ships with Phase 04 |
| UNIT_TEST / INTEGRATION_TEST / E2E_TEST / RESPONSIVE_TEST | Registry entries exist; handlers ship with Phase 05 |
| SCREENSHOT_CAPTURE / VIDEO_RECORDING | Registry entries exist; handlers ship with Phase 06 |

Until a handler exists, the agent claims the job, reports BLOCKED with `NO_HANDLER`, and the job is stored as failed with error code `BLOCKED`. That is deliberate: a job that did not run must never look green.
