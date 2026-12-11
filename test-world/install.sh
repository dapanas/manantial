#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
#
# Assembles the test world for a tmwAthena server in a folder of its own: the configuration and tables of
# The Mana World's server data, and in place of its maps and scripts the ones of test-world/server. Neither
# the server data nor this repository is changed: the target must be a folder of its own, new or assembled
# here before (it then keeps its saved accounts); anything else is refused.
#
# Usage: test-world/install.sh --serverdata DIR --target DIR [--ip 127.0.0.1]
#          [--login-port 6901] [--char-port 6122] [--map-port 5122]
#          [--bridge 127.0.0.1:8092] [--silent-port 6909] [--servers-data DIR]... [--update-host URL]
#   --serverdata  a clone of The Mana World's server data (the folder that holds login/, world/)
#   --target      where the world is assembled; the three servers are started from its folders (README.md)
#   --ip          the address the servers announce to the clients and reach each other by: the machine's own
#                 address on the network the players come from, or 127.0.0.1 when everything runs on it
#   --bridge, --silent-port, --servers-data
#                 for TARGET/servers.json, a list of two servers for serve.py --servers: one on --silent-port,
#                 where nothing must listen, and this world's, both behind the bridge at --bridge; with
#                 --servers-data (repeatable, the game's folder first) this world's server gets those client
#                 data folders as its own, written as the file server will find them
#   --update-host the address the login server announces as its update host (update_host), where a client
#                 looks for news.txt: for the test world, the folder game/updates of a file server that is not
#                 the page's (http://127.0.0.1:8094/game/updates). Without it the login server announces none
# Needs bash 4 or later, GNU coreutils and findutils (cp -t, realpath -m), sed and Python 3.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

SERVERDATA="" TARGET="" IP=127.0.0.1 LOGIN_PORT=6901 CHAR_PORT=6122 MAP_PORT=5122
BRIDGE=127.0.0.1:8092 SILENT_PORT=6909 SERVERS_DATA=() UPDATE_HOST=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --serverdata) SERVERDATA="$2" ;;
    --target) TARGET="$2" ;;
    --ip) IP="$2" ;;
    --login-port) LOGIN_PORT="$2" ;;
    --char-port) CHAR_PORT="$2" ;;
    --map-port) MAP_PORT="$2" ;;
    --bridge) BRIDGE="$2" ;;
    --silent-port) SILENT_PORT="$2" ;;
    --servers-data) SERVERS_DATA+=("$2") ;;
    --update-host) UPDATE_HOST="$2" ;;
    *) sed -n '5,25p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 1 ;;
  esac
  shift 2
done
if [ -z "$SERVERDATA" ] || [ -z "$TARGET" ]; then
  sed -n '5,25p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 1
fi
if [ ! -f "$SERVERDATA/world/map/conf/tmwa-map.conf" ]; then
  echo "FAIL: $SERVERDATA: not a clone of the server data (world/map/conf/tmwa-map.conf is missing)"
  exit 1
fi
case "$IP" in
  *[!0-9.]* | "") echo "FAIL: --ip $IP: not an IPv4 address"; exit 1 ;;
esac
[[ "$IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "FAIL: --ip $IP: not an IPv4 address"; exit 1; }
[[ "$BRIDGE" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}:[0-9]{1,5}$ ]] || { echo "FAIL: --bridge $BRIDGE: not IP:PORT"; exit 1; }
if [ -n "$UPDATE_HOST" ] && ! [[ "$UPDATE_HOST" =~ ^https?://[A-Za-z0-9._~:/-]{1,200}$ ]]; then
  echo "FAIL: --update-host $UPDATE_HOST: not an http or https address"
  exit 1
fi
for port in "$LOGIN_PORT" "$CHAR_PORT" "$MAP_PORT" "$SILENT_PORT"; do
  if ! [[ "$port" =~ ^[0-9]{1,5}$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    echo "FAIL: port $port: not a number from 1 to 65535"
    exit 1
  fi
done

# The target is emptied in part and rebuilt: it must not be, hold or be inside anything else's folder.
SERVERDATA="$(realpath "$SERVERDATA")"
TARGET="$(realpath -m "$TARGET")"
REPOSITORY="$(realpath "$HERE/..")"
MARKER="$TARGET/.test-world"
inside() { [ "$1" = "$2" ] || [[ "$1" == "$2"/* ]]; } # path, folder
if [ "$TARGET" = / ] || [ "$TARGET" = "$(realpath "$HOME")" ] || inside "$TARGET" "$SERVERDATA" ||
  inside "$SERVERDATA" "$TARGET" || inside "$TARGET" "$REPOSITORY" || inside "$REPOSITORY" "$TARGET"; then
  echo "FAIL: --target $TARGET: it has to be a folder of its own, outside the server data and this repository"
  exit 1
fi
if [ -e "$TARGET" ] && [ ! -f "$MARKER" ] && [ -n "$(ls -A "$TARGET" 2>/dev/null)" ]; then
  echo "FAIL: --target $TARGET: not empty and not assembled by this script ($MARKER is missing);" \
    "give a new folder, or an empty one"
  exit 1
fi
[ ! -e "$TARGET" ] || [ -d "$TARGET" ] || { echo "FAIL: --target $TARGET: not a folder"; exit 1; }
python3 "$HERE/generate.py" --check >/dev/null || { python3 "$HERE/generate.py" --check; exit 1; }

mkdir -p "$TARGET"/login/{conf,save,log} "$TARGET"/world/{conf,save,log} \
  "$TARGET"/world/map/{conf,db,data,npc,save,log}
echo "Assembled by test-world/install.sh: it rebuilds this folder's configuration, tables, maps and scripts." >"$MARKER"

# 1. From the server data: configuration and tables. The *.example files are not copied: the local ones are
#    written in step 3.
copy_base() {
  local source="$SERVERDATA/$1" target="$TARGET/$1"
  find "$target" -maxdepth 1 -type f -delete
  find "$source" -maxdepth 1 -type f ! -name '*.example' ! -name '.gitignore' -exec cp -t "$target" {} +
}
copy_base login/conf
copy_base world/conf
copy_base world/map/conf
copy_base world/map/db
cp "$SERVERDATA/world/map/db/const-debugflag.txt.example" "$TARGET/world/map/db/const-debugflag.txt"
cp "$SERVERDATA/world/map/conf/permissions_local.txt.example" "$TARGET/world/map/conf/permissions_local.txt"
cp "$SERVERDATA/world/map/conf/battle_local.conf.example" "$TARGET/world/map/conf/battle_local.conf"
cp "$SERVERDATA/world/map/conf/atcommand_local.conf.example" "$TARGET/world/map/conf/atcommand_local.conf"

# 2. The test world's maps and scripts, in place of the server data's. Both folders are rebuilt whole. The
#    master files of the map server are the server data's own with two lines changed, so they follow it:
#    start it with  tmwa-map conf/test-map.conf
rm -rf "$TARGET/world/map/npc" "$TARGET/world/map/data"
cp -r "$HERE/server/." "$TARGET/"
sed -e 's|^map_conf:.*|map_conf: conf/test-athena.conf|' \
  -e 's|^resnametable:.*|resnametable: data/test-resnametable.txt|' \
  "$SERVERDATA/world/map/conf/tmwa-map.conf" >"$TARGET/world/map/conf/test-map.conf"
sed -e 's|^import: *npc/scripts.conf.*|import: npc/test-scripts.conf|' \
  "$SERVERDATA/world/map/conf/map_athena.conf" >"$TARGET/world/map/conf/test-athena.conf"
for line in 'map_conf: conf/test-athena.conf' 'resnametable: data/test-resnametable.txt'; do
  grep -qx "$line" "$TARGET/world/map/conf/test-map.conf" ||
    { echo "FAIL: $SERVERDATA/world/map/conf/tmwa-map.conf: no line to replace with '$line'"; exit 1; }
done
grep -qx 'import: npc/test-scripts.conf' "$TARGET/world/map/conf/test-athena.conf" ||
  { echo "FAIL: $SERVERDATA/world/map/conf/map_athena.conf: no 'import: npc/scripts.conf' line to replace"; exit 1; }

# 3. Local configuration: ports, addresses and the passwords the three servers know each other by, made up
#    here and kept between runs.
secrets="$TARGET/.secrets"
if [ ! -f "$secrets" ]; then
  (umask 077; printf 'SERVER_PASSWORD=%s\nADMIN_PASSWORD=%s\n' \
    "$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)" \
    "$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)" >"$secrets")
fi
# shellcheck disable=SC1090
source "$secrets"
START_POINT="$(python3 -c "
import json, sys
start = json.load(open(sys.argv[1]))['start']
print('%s.gat,%d,%d' % (start['map'], start['x'], start['y']))" "$HERE/world.json")"

# These files carry the passwords: nobody else reads them, from the moment they are written.
umask 077
cat >"$TARGET/login/conf/login_local.conf" <<END
// Generated by test-world/install.sh. Do not edit: it is overwritten.
login_port: $LOGIN_PORT
admin_state: yes
admin_pass: $ADMIN_PASSWORD
ladminallowip: 127.0.0.1
main_server: Test world
userid: testsrv
passwd: $SERVER_PASSWORD
END
# The update host, announced to every client that logs in (login.cpp sends it before its answer).
[ -z "$UPDATE_HOST" ] || printf 'update_host: %s\n' "$UPDATE_HOST" >>"$TARGET/login/conf/login_local.conf"
# "LAN" for the login server is only this machine, by the address given. Three rules of the login server force
# it (tmwa, src/login/login.cpp):
#   - it gives a client the "lan_char_ip" address or the one the char server registered according to the
#     CHAR SERVER's address, not the client's;
#   - after 90 s it closes every connection that does not come from "lan_subnet", the char server's too;
#   - it does not start if "lan_char_ip" is not inside "lan_subnet".
# With the char server connected by that address and that address as the only "LAN", all three hold. A fourth
# follows: a client inside "lan_subnet" (the bridge, on this machine) is not held to one login every 5 s
# (conn_limit_enable), so test-world/smoke.sh leaves no time between the smoke test's logins.
cat >"$TARGET/login/conf/lan_support.conf" <<END
// Generated by test-world/install.sh. Replaces the server data's one.
lan_char_ip: $IP
lan_subnet: $IP
END
cat >"$TARGET/login/conf/ladmin_local.conf" <<END
// Generated by test-world/install.sh. Do not edit: it is overwritten.
login_ip: 127.0.0.1
login_port: $LOGIN_PORT
admin_pass: $ADMIN_PASSWORD
END
cat >"$TARGET/world/conf/char_local.conf" <<END
// Generated by test-world/install.sh. Do not edit: it is overwritten.
userid: testsrv
passwd: $SERVER_PASSWORD
server_name: Test world
login_ip: $IP
login_port: $LOGIN_PORT
char_ip: $IP
char_port: $CHAR_PORT
// Where a new character appears (world.json, "start").
start_point: $START_POINT
END
cat >"$TARGET/world/map/conf/map_local.conf" <<END
// Generated by test-world/install.sh. Do not edit: it is overwritten.
userid: testsrv
passwd: $SERVER_PASSWORD
char_ip: 127.0.0.1
char_port: $CHAR_PORT
map_ip: $IP
map_port: $MAP_PORT
END
[ -e "$TARGET/login/save/gm_account.txt" ] || : >"$TARGET/login/save/gm_account.txt"

# 4. A list of two servers for a second file server (serve.py --servers): one where nothing listens, first,
#    and this world's (world.json, "servers"). It holds no password.
umask 022
python3 - "$HERE/world.json" "$TARGET/servers.json" "$IP" "$LOGIN_PORT" "$SILENT_PORT" "$BRIDGE" \
  "${SERVERS_DATA[@]}" <<'END'
import json, sys
world, target, ip, login_port, silent_port, bridge = sys.argv[1:7]
named = json.load(open(world))["servers"]
live = dict(named["live"], gameHost=ip, gamePort=int(login_port), bridge=bridge)
if sys.argv[7:]:
    live["data"] = sys.argv[7:]
silent = dict(named["silent"], gameHost=ip, gamePort=int(silent_port), bridge=bridge)
with open(target, "w", encoding="utf-8") as file:
    json.dump([silent, live], file, indent=2)
    file.write("\n")
END

echo "Test world installed in $TARGET (login $LOGIN_PORT, char $CHAR_PORT, map $MAP_PORT, address $IP)."
echo "Start the three servers from it as test-world/README.md says."
