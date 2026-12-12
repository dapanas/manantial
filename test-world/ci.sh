#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
#
# The smoke test from nothing, on any Linux machine: fetches and builds what the test world needs, at fixed
# commits, starts the world and runs tools/smoke_test.py against it.
#
# Usage: test-world/ci.sh COMMAND [arguments]
#   pins           prints what the built programs and the data are fixed to, as key=value lines (cache keys)
#   build          the tmwAthena server and the WebSocket bridge, built into CI_ROOT; nothing already built at
#                  the fixed commit is built again. It leaves the server's protocol.py at CI_ROOT/tmwa/protocol.py
#   data           The Mana World's server data and client data, fetched into CI_ROOT at their fixed commits
#   up             assembles the test world and starts its servers, the bridge, its companion service, two file
#                  servers and the browser
#   smoke [ARGS]   test-world/smoke.sh against what `up` started; ARGS go on to tools/smoke_test.py
#   job NAME [ARGS]  the steps of one job of the table below: those of its groups that no job before it runs
#   jobs           the names of the jobs, as a JSON list
#   steps [NAME]   which steps each job runs (or that one), one job a line; fails if a step is in no job
#   down           stops everything `up` started
#   run [ARGS]     build, data, up, smoke ARGS, down
#
# Environment (all optional):
#   CI_ROOT        where everything is put (default ~/.cache/manantial-ci): src/ (sources), tmwa/ and bridge/
#                  (what is built), data/ (server data and client data), world/ (the assembled world), log/
#                  (the servers' logs, the smoke test's log and its screenshots), run/ (process ids). The built
#                  server carries CI_ROOT inside it: a copy of tmwa/ works only at the same path
#   CI_TMWA_REPO, CI_SERVERDATA_REPO, CI_CLIENTDATA_REPO, CI_MANA_REPO
#                  where each is fetched from instead of The Mana World's public repositories (a local clone)
#   CI_BROWSER     docker (default): the headless Chromium runs as a container of BROWSER_IMAGE, on the host's
#                  network; a path: that Chromium or Chrome program is started headless; none: a browser
#                  already listens for the DevTools protocol on CI_CDP_PORT
#   CI_BROWSER_NAME  the browser container's name (default manantial-ci-browser)
#   CI_LOGIN_PORT 6901, CI_CHAR_PORT 6122, CI_MAP_PORT 5122, CI_SILENT_PORT 6909, CI_BRIDGE_PORT 8092,
#   CI_WEB_PORT 8093, CI_WEB2_PORT 8094, CI_CDP_PORT 9333, CI_COMPANION_PORT 8096
# Needs: bash 4, GNU coreutils, git, Python 3, g++ 13 or later with CMake (the server), cargo (the bridge), and docker or a
# Chromium (the browser). Everything listens on 127.0.0.1 only.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$HERE")"

# What the test world is tested with (README.md): the server, the data and the bridge, each at one commit.
TMWA_REPO="${CI_TMWA_REPO:-https://git.themanaworld.org/tmw/tmwa.git}"
TMWA_COMMIT=552e58feefde969ce1d56b4c6cd74099d68465e7
SERVERDATA_REPO="${CI_SERVERDATA_REPO:-https://git.themanaworld.org/tmw/serverdata.git}"
SERVERDATA_COMMIT=44de26abd755f10d6506ba491aa460be3136eef1
CLIENTDATA_REPO="${CI_CLIENTDATA_REPO:-https://git.themanaworld.org/tmw/clientdata.git}"
CLIENTDATA_COMMIT=fe76a0ca87ba41034c4aba4faa3e13650d57c540
MANA_REPO="${CI_MANA_REPO:-https://git.themanaworld.org/mana/mana.git}"
BRIDGE_COMMIT=ac69c1fb332266d36efdd0882a1eb7413faf0174      # branch ws-tcp-proxy: tools/ws-tcp-proxy
BROWSER_IMAGE=chromedp/headless-shell:158.0.8127.18

# The jobs the smoke test is split into, to run side by side, each on a world of its own: a name and the groups
# of tools/smoke_test.py it runs (--list shows them). A step that belongs to groups of several jobs runs in the
# first of them only. Every step must be in a job (`steps` checks it, and so does tools/validate.py). They are
# put together so that the jobs take about as long as each other.
JOBS=(
  "world: walking map effects beings theme sound night"
  "interface: windows notices dialog items storage keys characters skills"
  "players: players chat trade party attacking"
  "session: account connection news servers version"
)

ROOT="${CI_ROOT:-$HOME/.cache/manantial-ci}"
LOGIN_PORT="${CI_LOGIN_PORT:-6901}" CHAR_PORT="${CI_CHAR_PORT:-6122}" MAP_PORT="${CI_MAP_PORT:-5122}"
SILENT_PORT="${CI_SILENT_PORT:-6909}" BRIDGE_PORT="${CI_BRIDGE_PORT:-8092}"
WEB_PORT="${CI_WEB_PORT:-8093}" WEB2_PORT="${CI_WEB2_PORT:-8094}" CDP_PORT="${CI_CDP_PORT:-9333}"
COMPANION_PORT="${CI_COMPANION_PORT:-8096}"
BROWSER="${CI_BROWSER:-docker}" BROWSER_NAME="${CI_BROWSER_NAME:-manantial-ci-browser}"
export GIT_TERMINAL_PROMPT=0

usage() { sed -n '5,36p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

# Fetches one commit of a repository into a folder, without its history; nothing when it is there already.
fetch_commit() { # repository, commit, folder
  local repository="$1" commit="$2" folder="$3"
  if [ "$(git -C "$folder" rev-parse HEAD 2>/dev/null || true)" = "$commit" ]; then return; fi
  rm -rf "$folder"
  mkdir -p "$folder"
  git -C "$folder" init -q
  git -C "$folder" remote add origin "$repository"
  git -C "$folder" fetch -q --depth 1 origin "$commit"
  git -C "$folder" -c advice.detachedHead=false checkout -q FETCH_HEAD
}

build() {
  mkdir -p "$ROOT/src"
  if [ "$(cat "$ROOT/tmwa/SOURCE" 2>/dev/null || true)" != "$TMWA_COMMIT" ]; then
    echo "Building the tmwAthena server at ${TMWA_COMMIT:0:8}..."
    # With its history and tags (the build takes its version number from the nearest tag) and its submodules.
    rm -rf "$ROOT/src/tmwa" "$ROOT/tmwa"
    git clone -q "$TMWA_REPO" "$ROOT/src/tmwa"
    git -C "$ROOT/src/tmwa" -c advice.detachedHead=false checkout -q "$TMWA_COMMIT"
    git -C "$ROOT/src/tmwa" submodule update -q --init --recursive
    cmake -S "$ROOT/src/tmwa" -B "$ROOT/src/tmwa/build" -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX="$ROOT/tmwa" -DCMAKE_INSTALL_SYSCONFDIR="$ROOT/tmwa/etc" \
      -DCMAKE_INSTALL_LOCALSTATEDIR="$ROOT/tmwa/var" >"$ROOT/src/tmwa-build.log" 2>&1 \
      && cmake --build "$ROOT/src/tmwa/build" -j"$(nproc)" >>"$ROOT/src/tmwa-build.log" 2>&1 \
      && cmake --install "$ROOT/src/tmwa/build" >>"$ROOT/src/tmwa-build.log" 2>&1 \
      || { tail -n 40 "$ROOT/src/tmwa-build.log"; echo "FAIL: the server did not build ($ROOT/src/tmwa-build.log)"; exit 1; }
    # The protocol the client's packets are generated from, for tools/validate.py (TMWA_PROTOCOL_PY).
    cp "$ROOT/src/tmwa/tools/protocol.py" "$ROOT/tmwa/protocol.py"
    echo "$TMWA_COMMIT" >"$ROOT/tmwa/SOURCE"
  fi
  if [ "$(cat "$ROOT/bridge/SOURCE" 2>/dev/null || true)" != "$BRIDGE_COMMIT" ]; then
    echo "Building the bridge at ${BRIDGE_COMMIT:0:8}..."
    rm -rf "$ROOT/bridge"
    fetch_commit "$MANA_REPO" "$BRIDGE_COMMIT" "$ROOT/src/mana"
    CARGO_TARGET_DIR="$ROOT/src/bridge-target" cargo build --quiet --release --locked \
      --manifest-path "$ROOT/src/mana/tools/ws-tcp-proxy/Cargo.toml"
    mkdir -p "$ROOT/bridge"
    cp "$ROOT/src/bridge-target/release/ws-tcp-proxy" "$ROOT/bridge/ws-tcp-proxy"
    echo "$BRIDGE_COMMIT" >"$ROOT/bridge/SOURCE"
  fi
  echo "Built: server ${TMWA_COMMIT:0:8}, bridge ${BRIDGE_COMMIT:0:8} ($ROOT)"
}

data() {
  fetch_commit "$SERVERDATA_REPO" "$SERVERDATA_COMMIT" "$ROOT/data/serverdata"
  fetch_commit "$CLIENTDATA_REPO" "$CLIENTDATA_COMMIT" "$ROOT/data/clientdata"
  echo "Data: server data ${SERVERDATA_COMMIT:0:8}, client data ${CLIENTDATA_COMMIT:0:8}"
}

# Starts a program in the background, in a folder, with its output in a log and its process id kept. Its lines
# reach the log as it writes them: `up` waits for one of the char server's.
start() { # name, folder, program and arguments...
  local name="$1" folder="$2"
  shift 2
  (cd "$folder" && exec setsid stdbuf -oL -eL "$@" >"$ROOT/log/$name.log" 2>&1 </dev/null) &
  echo $! >"$ROOT/run/$name.pid"
}

down() {
  local file pid
  # The map server first, the login server last: each saves as it ends.
  for name in browser web2 web companion bridge tmwa-map tmwa-char tmwa-login; do
    file="$ROOT/run/$name.pid"
    [ -f "$file" ] || continue
    pid="$(cat "$file")"
    if kill -TERM "$pid" 2>/dev/null; then
      for _ in $(seq 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
      kill -KILL "$pid" 2>/dev/null || true
    fi
    rm -f "$file"
  done
  if [ "$BROWSER" = docker ]; then docker rm -f "$BROWSER_NAME" >/dev/null 2>&1 || true; fi
}

up() {
  [ -x "$ROOT/tmwa/bin/tmwa-map" ] && [ -x "$ROOT/bridge/ws-tcp-proxy" ] || { echo "FAIL: nothing built in $ROOT; run: test-world/ci.sh build"; exit 1; }
  [ -d "$ROOT/data/clientdata/graphics" ] || { echo "FAIL: no data in $ROOT; run: test-world/ci.sh data"; exit 1; }
  down
  mkdir -p "$ROOT/log" "$ROOT/run"
  rm -f "$ROOT/log/"*.log
  local clientdata="$ROOT/data/clientdata" world="$ROOT/world"
  "$HERE/install.sh" --serverdata "$ROOT/data/serverdata" --target "$world" --ip 127.0.0.1 \
    --login-port "$LOGIN_PORT" --char-port "$CHAR_PORT" --map-port "$MAP_PORT" --bridge "127.0.0.1:$BRIDGE_PORT" \
    --silent-port "$SILENT_PORT" --servers-data "$HERE/client" --servers-data "$clientdata" \
    --update-host "http://127.0.0.1:$WEB2_PORT/game/updates" >/dev/null
  export PATH="$ROOT/tmwa/bin:$PATH" LD_LIBRARY_PATH="$ROOT/tmwa/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  start tmwa-login "$world/login" tmwa-login; sleep 1
  start tmwa-char "$world/world" tmwa-char; sleep 1
  start tmwa-map "$world/world/map" tmwa-map conf/test-map.conf
  for _ in $(seq 60); do
    grep -q 'Map-Server 0 connected' "$ROOT/log/tmwa-char.log" 2>/dev/null && break
    sleep 1
  done
  if ! grep -q 'Map-Server 0 connected' "$ROOT/log/tmwa-char.log" 2>/dev/null; then
    echo "FAIL: the servers did not start"
    tail -n 8 "$ROOT/log/"tmwa-*.log || true
    down
    exit 1
  fi
  start bridge "$ROOT" "$ROOT/bridge/ws-tcp-proxy" --listen "127.0.0.1:$BRIDGE_PORT" --allow "127.0.0.1:$LOGIN_PORT" \
    --allow "127.0.0.1:$CHAR_PORT" --allow "127.0.0.1:$MAP_PORT" --allow "127.0.0.1:$SILENT_PORT"
  local serve=(python3 "$REPO/tools/serve.py" --host 127.0.0.1 --data "$HERE/client" --data "$clientdata" --game "$HERE/game")
  # The world's companion service, and the first file server handing its companion prefix on to it.
  start companion "$REPO" python3 "$HERE/companion.py" --port "$COMPANION_PORT"
  start web "$REPO" "${serve[@]}" --port "$WEB_PORT" --game-host 127.0.0.1 --game-port "$LOGIN_PORT" --bridge "127.0.0.1:$BRIDGE_PORT" \
    --companion "/companion/=127.0.0.1:$COMPANION_PORT"
  start web2 "$REPO" "${serve[@]}" --port "$WEB2_PORT" --servers "$world/servers.json"
  local flags=(--no-sandbox --use-gl=angle --use-angle=swiftshader --remote-debugging-address=127.0.0.1
               "--remote-debugging-port=$CDP_PORT" --disable-gpu --window-size=390,844)
  case "$BROWSER" in
    none) ;;
    docker)
      docker run -d --name "$BROWSER_NAME" --network host --shm-size=1g \
        --entrypoint /headless-shell/headless-shell "$BROWSER_IMAGE" "${flags[@]}" >/dev/null ;;
    *) start browser "$ROOT" "$BROWSER" --headless=new "--user-data-dir=$ROOT/run/browser-profile" "${flags[@]}" about:blank ;;
  esac
  # Everything answers before the test starts.
  for _ in $(seq 60); do
    if python3 - "$WEB_PORT" "$WEB2_PORT" "$CDP_PORT" <<'END' 2>/dev/null
import sys, urllib.request
for port, path in zip(sys.argv[1:], ("config.json", "config.json", "json/version")):
    urllib.request.urlopen("http://127.0.0.1:%s/%s" % (port, path), timeout=2).read()
END
    then
      echo "Up: http://127.0.0.1:$WEB_PORT/ (two servers: http://127.0.0.1:$WEB2_PORT/), DevTools on $CDP_PORT, logs in $ROOT/log"
      return
    fi
    sleep 1
  done
  echo "FAIL: a file server or the browser does not answer (ports $WEB_PORT, $WEB2_PORT, $CDP_PORT)"
  tail -n 5 "$ROOT/log/web.log" "$ROOT/log/web2.log" "$ROOT/log/bridge.log" 2>/dev/null || true
  down
  exit 1
}

smoke() {
  mkdir -p "$ROOT/log"
  SMOKE_URL="http://127.0.0.1:$WEB_PORT/" SMOKE_CDP_PORT="$CDP_PORT" SMOKE_SERVERS_URL="http://127.0.0.1:$WEB2_PORT/" \
    "$HERE/smoke.sh" --log "$ROOT/log/smoke.log" --screenshots "$ROOT/log/screenshots" "$@"
}

# The steps of each job, as "name: step|step|...": python reads the jobs from this file's table and the steps
# from tools/smoke_test.py. Fails when a job names a group that is not one, or a step is left in no job.
job_steps() {
  printf '%s\n' "${JOBS[@]}" | python3 -c '
import sys
sys.path.insert(0, sys.argv[1])
import smoke_test
jobs = [(line.split(":")[0].strip(), line.split(":")[1].split()) for line in sys.stdin if line.strip()]
unknown = sorted({group for _, groups in jobs for group in groups} - set(smoke_test.GROUPS))
if unknown:
    sys.exit("FAIL: test-world/ci.sh: no such group of the smoke test: " + ", ".join(unknown))
taken = set(smoke_test.ALWAYS)
for name, groups in jobs:
    own = [step.name for step in smoke_test.STEPS if step.name not in taken and set(step.groups) & set(groups)]
    taken.update(own)
    print("%s: %s" % (name, "|".join(own)))
left = [step.name for step in smoke_test.STEPS if step.name not in taken]
if left:
    sys.exit("FAIL: test-world/ci.sh: steps of the smoke test that no job runs: " + ", ".join(left))
' "$REPO/tools"
}

job() {
  local name="$1" line steps=() only=()
  shift
  line="$(job_steps | grep "^$name: ")" || { echo "FAIL: no job called $name (test-world/ci.sh jobs)"; exit 1; }
  IFS='|' read -r -a steps <<<"${line#*: }"
  for step in "${steps[@]}"; do only+=(--only "$step"); done
  smoke "${only[@]}" "$@"
}

case "${1:-}" in
  pins)
    echo "programs=tmwa-${TMWA_COMMIT:0:12}-bridge-${BRIDGE_COMMIT:0:12}"
    echo "data=serverdata-${SERVERDATA_COMMIT:0:12}-clientdata-${CLIENTDATA_COMMIT:0:12}"
    echo "browser=$BROWSER_IMAGE" ;;
  build) build ;;
  data) data ;;
  up) up ;;
  down) down; echo "Stopped." ;;
  smoke) shift; smoke "$@" ;;
  job) [ "$#" -ge 2 ] || { usage; exit 2; }; shift; job "$@" ;;
  jobs) job_steps | python3 -c 'import json, sys; print(json.dumps([line.split(":")[0] for line in sys.stdin]))' ;;
  steps) if [ "$#" -ge 2 ]; then job_steps | grep "^$2: "; else job_steps; fi ;;
  run)
    shift
    build
    data
    up
    trap down EXIT
    smoke "$@" ;;
  *) usage; exit 2 ;;
esac
