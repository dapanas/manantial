#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
#
# Runs the client's smoke test (tools/smoke_test.py) against the test world, with the accounts, NPCs, monsters
# and portals world.json names. Needs the test world's servers, the WebSocket bridge and the file server up,
# and a headless Chromium listening for the DevTools protocol (README.md says how to start each).
#
# Usage: test-world/smoke.sh [arguments for smoke_test.py]
#   Every argument goes on to smoke_test.py after the world's own, for instance:
#   --list           the steps, their groups and what each needs; starts nothing
#   --group NAME     only the steps of that group (repeatable); --only STEP, only that step (repeatable)
#   --skip STEP      without that step (repeatable)
#   --log FILE       also write the run to FILE
#   --screenshots DIR
#   SMOKE_URL        where the file server answers (default http://127.0.0.1:8093/)
#   SMOKE_CDP_PORT   the port of the browser's DevTools protocol (default 9333)
#   SMOKE_SERVERS_URL  where a second file server answers with the list of two servers that install.sh wrote
#                    (README.md, "A page with two servers"); without it the server list step says SKIP
#   SMOKE_UPDATE_HOST  the update host install.sh --update-host made the login server announce, which the news
#                    step then requires the client to read; by default SMOKE_SERVERS_URL's game/updates, and
#                    empty for a login server that announces none (the step then feeds the client one)
#   SMOKE_LOGIN_EVERY  the seconds the test leaves between two of its logins (smoke_test.py --login-every): 0 by
#                    default, since install.sh puts the world's address in the login server's lan_subnet, which it
#                    does not pace; 6 for a login server that bridge reaches from another address
#   SMOKE_PASSWORD   the password of the three test accounts; without it one is made up on the first run and
#                    kept outside the repository, in ${XDG_STATE_HOME:-~/.local/state}/manantial/smoke-password.
#                    The first run creates the accounts.
# Needs bash 4 or later and Python 3.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

listing=""
for argument in "$@"; do [ "$argument" = "--list" ] && listing=yes; done

# A listing logs in nowhere: it needs no password, and makes none up.
if [ -z "${SMOKE_PASSWORD:-}" ] && [ -z "$listing" ]; then
  kept="${XDG_STATE_HOME:-$HOME/.local/state}/manantial/smoke-password"
  if [ ! -s "$kept" ]; then
    (umask 077; mkdir -p "$(dirname "$kept")"; head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16 >"$kept")
  fi
  SMOKE_PASSWORD="$(cat "$kept")"
fi
if [ -z "$listing" ]; then
  export SMOKE_PASSWORD
  export SMOKE_SECOND_PASSWORD="${SMOKE_SECOND_PASSWORD:-$SMOKE_PASSWORD}"
  export SMOKE_CREATION_PASSWORD="${SMOKE_CREATION_PASSWORD:-$SMOKE_PASSWORD}"
fi

# The arguments world.json gives, one per line.
mapfile -t world < <(python3 - "$HERE/world.json" <<'END'
import json, sys
world = json.load(open(sys.argv[1]))
npcs, accounts = world["npcs"], world["accounts"]
at = lambda key: "%s@%d,%d" % (npcs[key]["name"], npcs[key]["x"], npcs[key]["y"])
here, back = (next(p for p in world["portals"] if (p["map"] == world["start"]["map"]) == first) for first in (True, False))
print("\n".join([
    "--account-prefix", accounts["prefix"],
    "--user", accounts["first"]["user"], "--character", accounts["first"]["character"],
    "--second-user", accounts["second"]["user"], "--second-character", accounts["second"]["character"],
    "--creation-user", accounts["creation"]["user"], "--creation-character", accounts["creation"]["character"],
    "--npc", at("greeter"),
    "--layered-npc", at("layered"), "--layered-npc-sprites", str(npcs["layered"]["sprites"]),
    "--layered-npc-color", npcs["layered"]["color"],
    "--prompt-npc", at("asker"), "--shopkeeper", at("shopkeeper"),
    "--summoner", at("summoner"), "--announcer", at("crier"),
    "--painter", at("painter"), "--painter-item", str(npcs["painter"]["linkItem"]),
    "--companion-npc", at("clerk"),
    "--banker", at("banker"), "--unstorable-item", str(npcs["banker"]["lends"]["id"]),
    "--undroppable-item", str(npcs["banker"]["lends"]["id"]),
    "--storage-chest", at("chest"),
    "--unnamed-npc", at("unnamed"), "--suffixed-npc", at("suffixed"),
    "--gender-npc", at("changer"), "--gendered-item", str(npcs["changer"]["genderedItem"]),
    "--teacher", at("teacher"),
    "--outfitter", at("outfitter"),
    "--outfitter-items", ",".join("%s=%d" % kv for kv in npcs["outfitter"]["ids"].items()),
    "--portal", "%d,%d" % (here["x"], here["y"]), "--portal-back", "%d,%d" % (back["x"], back["y"]),
    "--pocket", "%d,%d" % (world["pocket"]["x"], world["pocket"]["y"]),
    "--server", world["servers"]["live"]["name"], "--silent-server", world["servers"]["silent"]["name"],
]))
END
)

several=()
[ -z "${SMOKE_SERVERS_URL:-}" ] || several=(--servers-url "$SMOKE_SERVERS_URL")
# The update host the login server announces: the second file server's game/updates, as README.md has it.
update_host="${SMOKE_UPDATE_HOST-${SMOKE_SERVERS_URL:+${SMOKE_SERVERS_URL%/}/game/updates}}"
several+=(--test-news)
[ -z "$update_host" ] || several+=(--update-host "$update_host")

# The page is served from this repository (test-world/README.md): the new version step may change its files'
# times of change, and only when the folder is named.
exec python3 "$HERE/../tools/smoke_test.py" --url "${SMOKE_URL:-http://127.0.0.1:8093/}" \
  --cdp-port "${SMOKE_CDP_PORT:-9333}" --login-every "${SMOKE_LOGIN_EVERY:-0}" "${world[@]}" "${several[@]}" \
  --client-folder "$HERE/.." --fight "$@"
