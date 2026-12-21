# Getting started

PiClaw runs one persistent single-user agent workspace. Docker and native installations use the same access validation; family accounts are removed.

## Docker

Start with the [README command](../README.md#quick-start-with-docker). It publishes port 8080 on the Docker host's loopback interface and mounts two host directories. Run it from a dedicated directory and keep that location for future upgrades.

- `--init` forwards signals and reaps child processes. Keep it enabled.
- `--restart unless-stopped` restarts the container after an unexpected exit or host reboot, unless you stopped it yourself.
- The image supports Linux AMD64 and ARM64; Docker Desktop supplies the Linux VM on macOS and Windows.
- On Linux, add `-e PUID="$(id -u)" -e PGID="$(id -g)"` if the container user needs to match your host user's ownership of the mounted directories.

Check startup with:

```bash
docker logs --tail 100 piclaw
docker ps --filter name=piclaw
```

If Docker runs on a remote host, open an SSH tunnel from your own computer, replacing `user@server` with that host:

```bash
ssh -N -L 8080:127.0.0.1:8080 user@server
```

Then visit `http://localhost:8080` on your computer. This keeps first-run setup off the public network. A localhost binding does not protect against other users on the same host.

### Docker Compose from source

The repository's [Compose file](../docker-compose.yml) uses the local `pibox:latest` image and names the container `pibox`. Build that image with `make build` before running `make up` or `docker compose up`; Compose does not build it automatically. Without the local image, Compose attempts to pull `pibox:latest` and fails with a pull-access error. It sets `init: true`, equivalent to `docker run --init`. Follow the [source-build workflow](development.md#build-from-source) to use it. It does not pull the published GHCR image.

## AOT releases

Download the matching machine-code AOT server from [GitHub Releases](https://github.com/rcarmo/piclaw/releases). Release 4.1 replaces the Bun-backed portable bundles.

| Platform | Asset suffix |
|---|---|
| Linux x64 | `linux-x64-aot.tar.gz` |
| Linux x64 without AVX | `linux-x64-baseline-aot.tar.gz` |
| Linux ARM64 | `linux-arm64-aot.tar.gz` |
| Apple Silicon macOS | `macos-arm64-aot.tar.gz` |
| Windows x64 | `windows-x64-aot.zip` |

Each archive contains the PiClaw server and its verified companion assets. It does not include Bun, `pi`, `imgcat` or `dip`. Bun, `imgcat` and `dip` ship in the amd64 and arm64 GHCR images. Native archive users need a separately installed Bun for workspace scripts that call it.

The `source.*` downloads are source archives, not runnable bundles. `source.SHA256SUMS` covers the source archives; every AOT archive has a sibling `.sha256` file.

### Install an AOT release

On Linux or macOS, verify and extract the archive, then install it to an absolute, user-owned prefix:

```bash
archive=piclaw-X.Y.Z-linux-x64-aot.tar.gz
sha256sum -c "$archive.sha256"          # use shasum -a 256 on macOS
tar -xzf "$archive"
prefix="$HOME/.local/opt/piclaw"
bash "${archive%.tar.gz}/install.sh" --install "$prefix"
"$prefix/current/bin/piclaw" --verify-compiled-install
```

On Windows, verify the ZIP checksum with `Get-FileHash`, extract it, then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\piclaw-X.Y.Z-windows-x64-aot\install.ps1 --install "$HOME\.local\opt\piclaw"
& "$HOME\.local\opt\piclaw\current\bin\piclaw.exe" --verify-compiled-install
```

Installation never configures a service or starts PiClaw. Run the executable as an ordinary user. The installer never writes global launchers; point the service or shell configuration at the `current` executable. Re-running it verifies an existing immutable release and switches `current` atomically.

Stop the running process before switching releases. Activate an earlier installed release by its exact name with `--activate PREFIX RELEASE`; file rollback does not restore database state.

On Apple Silicon macOS, the native Durable runtime uses the kernel boot session UUID, process identity and an exclusive workspace lock. Keep the workspace store on a local disk and run only one PiClaw process against it. If PiClaw refuses an unverifiable lock, stop all workspace runtimes and verify there is no owner before following the offline cleanup instructions in the error. The Windows bundle remains experimental; native Durable ownership is unavailable on Windows.

Windows shell commands run in attached child processes to keep stdout/stderr capturable. Unix-like hosts use detached process groups so abort and shutdown can terminate the process tree. Windows does not have identical process-tree termination behaviour, and the web terminal is disabled there by default.

### Start a native workspace

Run the installed executable from a Unix shell:

```bash
"$HOME/.local/opt/piclaw/current/bin/piclaw" --workspace "$HOME/piclaw-workspace" --host 127.0.0.1 --port 8080
```

Substitute another installation's `current/bin/piclaw` path as needed. In Windows PowerShell, use `--workspace "$HOME\piclaw-workspace"` and `current\bin\piclaw.exe`. Keep `--host 127.0.0.1` during setup: the runtime's default bind address is `0.0.0.0`.

The first start seeds missing workspace files, including `AGENTS.md`, skills and notes. Update `AGENTS.md` to describe your actual platform, workspace path, available tools and restart method; the seed describes a Debian container. Arrange service management separately if you need unattended restarts. Preserve the same workspace and Pi profile when changing launchers or service configuration.

## First chat

1. Open `http://localhost:8080` and send `/login` in chat.
2. Choose your provider and complete its credential or browser-authorisation flow. For custom OpenAI-compatible endpoints, use the provider setup controls; see [provider configuration](configuration.md#provider-setup-via-login) and [llama.cpp](llama-cpp.md).
3. Select an available model with `/model` and send a small file-creation request. Confirm that the file appears in the workspace browser.
4. Use Settings to select the UI language and appearance. Add optional integrations through [Settings and add-ons](settings-and-addons.md).

`/login` configures model access. Browser authentication is separate. Provider credentials and model metadata persist in the Pi profile, so do not add duplicate API keys to deployment variables unless a specific provider's setup requires them.

## Secure browser access

A fresh single-user instance permits unauthenticated access. Keep it on loopback or a private tunnel while setting up the login gate:

1. Send `/totp` in the web UI.
2. Scan the QR code into an authenticator app and confirm a current six-digit code in the card. The login gate is enabled only after successful confirmation.
3. Sign in with TOTP, then open **Settings → Authentication → Passkeys → Add passkey**. Name the key and complete the native browser prompt. You can add more keys after signing in with an existing passkey, including in passkey-only mode. Passkeys are bound to the hostname used for enrolment; choose the hostname you will actually use.
4. Before remote access, configure HTTPS and a [reverse proxy](reverse-proxy.md), or PiClaw's own [TLS settings](configuration.md#web-server). Enable `PICLAW_TRUST_PROXY=1` only behind a trusted proxy that overwrites forwarding headers; prevent clients from reaching the backend directly.

The [authentication reference](configuration.md#authentication-totp--passkeys) covers preconfigured TOTP, enrolment, reset, expiry and passkey-only policies. Do not select passkey-only mode before enrolling and testing a usable passkey. Protect provider credentials, downloaded files and backups independently of the browser login gate.

## Persistent files and backups

For the README's Docker command:

| Host path | Container path | Contents |
|---|---|---|
| `./home` | `/config` | Pi profile and Git configuration; `/home/agent/.pi` links to `/config/.pi` |
| `./home/.pi/agent/` | `/config/.pi/agent/` | Provider credentials (`auth.json`), model metadata (`models.json`) and other Pi profile state |
| `./workspace` | `/workspace` | Projects, notes, skills, `.piclaw` configuration, database and runtime data |

Native installs use your chosen workspace and Pi profile (normally `~/.pi/agent`, unless overridden). See [path overrides](configuration.md#path-overrides).

Saved conversations and settings persist on the server. Browser drafts and unsaved edits are not a backup. **Never delete `.piclaw/store/messages.db`**: it stores chat history, media, tasks, token usage, keychain entries and authentication records. Session data and workspace files must also be preserved; see the [storage inventory](storage.md).

For a simple consistent backup, stop PiClaw and copy both persistent directories, including hidden files, before restarting it. Preserve external configuration and the keychain bootstrap key or key file separately and securely. If backing up while running, use an atomic database snapshot and a coordinated file-backup procedure; copying a live SQLite database file alone is insufficient. A lost or changed keychain master key makes its encrypted secrets unreadable.

The optional `.env.sh` in the workspace supplies shell/startup environment overrides, such as `PATH` and `GH_CONFIG_DIR`. Invalid shell contents can break startup. Use the [environment hook reference](configuration.md#workspace-environment-hook-workspaceenvsh) and [keychain](keychain.md) for configuration and secrets respectively.

## Upgrades

1. Read the target release notes and record the current image tag or native release path.
2. Stop PiClaw and take a coordinated backup of its workspace, Pi profile, configuration and key material.
3. For Docker, pull the chosen `ghcr.io/rcarmo/piclaw:vX.Y.Z` tag, remove the stopped container and recreate it with the same mounts, ports and environment. Do not remove the mounted host directories. The README uses `latest` for initial setup; an explicit version avoids unexpected changes on recreation.
4. For a native installation, verify and install the new AOT archive, then switch the service to `current/bin/piclaw` (or `current\bin\piclaw.exe`). The installer does not restart a running process.
5. Check startup logs, model access and existing conversations/files before deleting any backup.

Database migrations can make older binaries incompatible. Keeping an old executable does not make a downgrade safe: restore a matching backup into a separate environment when necessary. Never delete database access markers or change access mode to force an older binary to start.

## First-run problems

| Symptom | Check |
|---|---|
| Browser cannot connect | Container/process logs, port conflicts and the host on which you opened the browser; remote Docker hosts need a tunnel or secured proxy |
| UI opens but the agent cannot answer | `/login`, the selected model, provider permissions and network access from the runtime |
| Local model server is unreachable from Docker | `localhost` inside a container is the container itself; use a host address reachable from its network |
| Provider login disappears after recreation | Both persistent mounts, especially `home/.pi/agent/`, and whether the service uses the same Pi profile |
| Uploads or edits fail | Ownership and permissions of the mounted workspace; match `PUID`/`PGID` where appropriate |
| Passkey or origin checks fail behind a proxy | HTTPS hostname, forwarding headers, proxy trust and direct-backend restrictions in the [proxy guide](reverse-proxy.md) |
