// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated from The Mana World Athena server (src/map/path.cpp): Copyright © ????-2004 Athena Dev Teams,
// Copyright © 2004-2011 The Mana World Development Team, Copyright © 2011-2014 Ben Longbons, Copyright © 2013
// Stefan Dombrowski; GPL-3.0-or-later. See CREDITS.md.
//
// tmwAthena's path search, step for step: the path the server walks a being along when it is told to go from
// one tile to another (pc_walktoxy_sub, mob_walktoxy_sub). The client draws the beings on that same path, so
// that what the server says next (a new destination taken halfway, another being's walk) finds them where it
// has them. Its quirks are kept on purpose, since each one changes the path the server picks or whether it finds
// one at all: the straight line tried first, the table of 48 x 48 places that a farther tile shares with a
// nearer one, the heap of 150 places and its order among equal costs.

const MAX_WALKPATH = 48;         // map.hpp: the steps a path may have, and the side of the search's table
const MAX_HEAP = 150;            // path.cpp
const TABLE = MAX_WALKPATH * MAX_WALKPATH;
// The eight directions in the order the search tries them, with what a step costs (14 a diagonal, 10 straight).
const NEIGHBOURS = [[1, -1, 14], [1, 0, 10], [1, 1, 14], [0, 1, 10], [-1, 1, 14], [-1, 0, 10], [-1, -1, 14], [0, -1, 10]];
// The search's table and heap, made once and cleared at each search: a move of every being in view may search
// twice, and new arrays each time would leave a phone's memory to collect (some 48 KiB a search).
const tx = new Int32Array(TABLE), ty = new Int32Array(TABLE), dist = new Int32Array(TABLE);
const before = new Int32Array(TABLE), cost = new Int32Array(TABLE), flag = new Uint8Array(TABLE);
// The server's heap holds MAX_HEAP + 1 ints, and one place's eight neighbours can push it past them before the
// search checks its size: in C that writes beyond the array (undefined behavior), here into the spare places.
// Either way the search ends right after with no path (heap[0] >= MAX_HEAP - 5), so the overflow changes nothing.
const heap = new Int32Array(MAX_HEAP + 1 + 8);

/**
 * The tiles a being walks from (x0, y0) to (x1, y1) on the server, the first excluded: [{x, y}, ...], [] when the
 * two are the same tile, or null when the server finds no path (it then refuses the walk). walkable(x, y): whether
 * a tile of the map can be walked on (false outside the map).
 */
export function pathSearch(walkable, x0, y0, x1, y1) {
  if (!walkable(x1, y1)) return null;
  // can_move: a step to a neighbour, a diagonal only past two free corners.
  const canMove = (ax, ay, bx, by) => {
    if (Math.abs(ax - bx) > 1 || Math.abs(ay - by) > 1) return false;
    if (!walkable(ax, ay) || !walkable(bx, by)) return false;
    if (ax === bx || ay === by) return true;
    return walkable(ax, by) && walkable(bx, ay);
  };

  // First the straight line: diagonally while both coordinates differ, then straight.
  const dx = x1 - x0 < 0 ? -1 : 1, dy = y1 - y0 < 0 ? -1 : 1;
  const line = [];
  for (let x = x0, y = y0; x !== x1 || y !== y1;) {
    if (line.length >= MAX_WALKPATH) return null;
    const sx = x !== x1 ? dx : 0, sy = y !== y1 ? dy : 0;
    if (!canMove(x, y, x + sx, y + sy)) break;
    x += sx;
    y += sy;
    line.push({ x, y });
    if (x === x1 && y === y1) return line;
  }

  // Else an A* search over a table of 48 x 48 places, a tile at (x + y * 48) % 2304: a tile whose place another
  // holds is given up as an error, which ends the search.
  for (const table of [tx, ty, dist, before, cost, flag]) table.fill(0);
  heap[0] = 0;
  const index = (x, y) => (x + y * MAX_WALKPATH) % TABLE;
  const costOf = (i) => (Math.abs(x1 - tx[i]) + Math.abs(y1 - ty[i])) * 10 + dist[i];
  const half = (h) => Math.trunc((h - 1) / 2);   // C's division, which rounds -1 / 2 to 0

  const push = (i) => {
    heap[0]++;
    let h = heap[0] - 1;
    for (let p = half(h); h > 0 && cost[i] < cost[heap[p + 1]]; p = half(h)) { heap[h + 1] = heap[p + 1]; h = p; }
    heap[h + 1] = i;
  };
  const update = (i) => {
    let h = 0;
    while (h < heap[0] && heap[h + 1] !== i) h++;
    // Never reached: the server ends the whole program here (exit(1), "update_heap_path bug"); here, no path.
    if (h === heap[0]) return false;
    for (let p = half(h); h > 0 && cost[i] < cost[heap[p + 1]]; p = half(h)) { heap[h + 1] = heap[p + 1]; h = p; }
    heap[h + 1] = i;
    return true;
  };
  const pop = () => {
    if (heap[0] <= 0) return -1;
    const top = heap[1], last = heap[heap[0]];
    heap[0]--;
    let h = 0, k = 2;
    for (; k < heap[0]; k = k * 2 + 2) {
      if (cost[heap[k + 1]] > cost[heap[k]]) k--;
      heap[h + 1] = heap[k + 1];
      h = k;
    }
    if (k === heap[0]) { heap[h + 1] = heap[k]; h = k - 1; }
    for (let p = half(h); h > 0 && cost[heap[p + 1]] > cost[last]; p = half(h)) { heap[h + 1] = heap[p + 1]; h = p; }
    heap[h + 1] = last;
    return top;
  };
  // add_path: 0 when the tile was taken or already known, 1 when its place is another's; null on the server's bug.
  const add = (x, y, d, from) => {
    const i = index(x, y);
    if (tx[i] === x && ty[i] === y) {
      if (dist[i] > d) {
        dist[i] = d;
        before[i] = from;
        cost[i] = costOf(i);
        if (flag[i]) push(i);
        else if (!update(i)) return null;
        flag[i] = 0;
      }
      return 0;
    }
    if (tx[i] || ty[i]) return 1;
    tx[i] = x;
    ty[i] = y;
    dist[i] = d;
    before[i] = from;
    cost[i] = costOf(i);
    flag[i] = 0;
    push(i);
    return 0;
  };

  const origin = index(x0, y0);
  tx[origin] = x0;
  ty[origin] = y0;
  cost[origin] = costOf(origin);
  push(origin);
  for (;;) {
    if (heap[0] === 0) return null;
    const rp = pop();
    const x = tx[rp], y = ty[rp];
    if (x === x1 && y === y1) {
      let length = 0;
      for (let i = rp; length < 100 && i !== origin; i = before[i]) length++;
      if (length === 100 || length >= MAX_WALKPATH) return null;
      const path = new Array(length);
      for (let i = rp, j = length - 1; j >= 0; i = before[i], j--) path[j] = { x: tx[i], y: ty[i] };
      return path;
    }
    let errors = 0;
    for (const [sx, sy, step] of NEIGHBOURS) {
      if (!canMove(x, y, x + sx, y + sy)) continue;
      const added = add(x + sx, y + sy, dist[rp] + step, rp);
      if (added === null) return null;
      errors += added;
    }
    flag[rp] = 1;
    if (errors || heap[0] >= MAX_HEAP - 5) return null;
  }
}
