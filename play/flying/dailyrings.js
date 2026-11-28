"use strict";

/**
 * Daily ring course: Brain Drain Racing's daily race, for the air. A new place every day, not one of the regular
 * courses: a landscape and ten rings generated from the date, then a landing at its runway. Each day's result is
 * kept for streaks and trends.
 *
 * The rings sit on a "star-shaped" loop round the middle of the map (control points at increasing angles, each
 * at its own distance), so the course can never cross itself. A candidate is thrown away if a turn is too sharp,
 * rings are too close, it leaves the map, or the whole flight would take under three minutes; then the next one
 * from the same seed is tried. Every ring, and the straight line between rings, clears the terrain.
 *
 * History (saved as "dailyRings"): { "2026-11-21": { seconds, pace, flights } } where seconds is the day's fastest
 * full flight (start to touchdown), pace the day's fastest ring pace in m/s (ring distance over ring time, so it
 * compares across different courses) and flights how many courses were finished that day.
 */
window.CapeFlight.dailyRings = (() => {
  const RINGS = 10;
  /** Seconds the whole flight (start, rings, landing) must take at Arcade cruise speed. */
  const MIN_SECONDS = 180, CRUISE = 44;
  /** Metres: distance of the loop from the middle of the map, and how far the rings may stray from the middle. */
  const BASE = [1100, 1300], LIMIT = 1400;
  /** Metres between consecutive rings, and between any two rings. */
  const SPACING = 450, GAP = 300;
  /** The sharpest turn at a ring, radians. */
  const MAX_TURN = 80 * Math.PI / 180;
  /** Metres above the terrain: a ring (seeded, from this range), and the line between rings at its lowest. */
  const CLEARANCE = [70, 120], LINE_CLEARANCE = 45;
  /** Metres either side of the line between rings that must clear the terrain: a turning plane strays that far,
   *  and mesa walls are too steep to climb out of. */
  const DRIFT = 150;
  /** Metres behind the first ring that the plane starts. */
  const LEAD_IN = 450;
  const ATTEMPTS = 200, KEEP_DAYS = 400, TREND_DAYS = 7;

  const FIRST = ["Copper", "Falcon", "Granite", "Juniper", "Maple", "Silver", "Thunder", "Willow", "Cobalt", "Ember",
    "Harbor", "Meadow", "Raven", "Summit", "Timber", "Coral"];
  const KINDS = {hills: ["Hills", "Downs", "Ridge"], basin: ["Valley", "Basin", "Hollow"], mesas: ["Mesas", "Buttes", "Bluffs"],
    volcano: ["Isle", "Crater", "Peak"], cliffs: ["Head", "Cliffs", "Point"]};

  /** A runway position on flat ground near the middle. The approach comes in from the south, or with `inward`
   *  from the middle of the map (where hills worlds are low; their uplands rise toward the edge). */
  function strip(rng, xRange, inward = false) {
    return window.CapeFlight.homeStrip(Math.round(rng.range(...xRange)), Math.round(rng.range(250, 420)), 0,
      Math.round((rng.range(-.22, .22) + (inward ? Math.PI : 0)) * 100) / 100);
  }

  /**
   * Today's world: a landscape that is not one of the regular courses, made from the same parts (a terrain form
   * with its own shape, a sky, ground and sea from the regular courses' looks, a name and a runway), the same for
   * everyone on the day and different every day. Racing picks a scenery region for its daily track the same way.
   */
  function world(day) {
    const rng = BDR.rng(BDR.hash("ringworld:" + day));
    const looks = Object.values(window.CapeFlight.courses).filter(c => c.groundStyle === "landscape");
    const look = rng.pick(looks);
    const type = rng.pick(Object.keys(KINDS));
    let terrain, home, coast = false;
    // Clear of the runway and of the landing circuit, which swings about 400 m to either side and 900 m out.
    const away = (x, z, from, room) => Math.hypot(x - from.x, z - from.z) > room && !(Math.abs(x - from.x) < 750 + room / 2 && z > from.z - 350 - room / 2);
    if (type === "hills") {
      terrain = {type, base: Math.round(rng.range(20, 32)), upland: [rng.int(600, 760), rng.int(1100, 1300), rng.int(70, 140)]};
      home = strip(rng, [-220, 220], true);
    } else if (type === "basin") {
      terrain = {type, base: Math.round(rng.range(20, 30)), rim: [rng.int(480, 650), rng.int(1250, 1400), rng.int(150, 220)]};
      home = strip(rng, [-200, 200]);
    } else if (type === "mesas") {
      home = strip(rng, [-220, 220]);
      const mesas = [];
      for (let tries = 0; mesas.length < 5 && tries < 200; tries++) {
        const m = [rng.int(-1100, 1100), rng.int(-1100, 1100), rng.int(110, 360), rng.int(100, 300), rng.int(130, 340)];
        if (away(m[0], m[1], home, Math.max(m[2], m[3]) + 260) && mesas.every(o => Math.hypot(o[0] - m[0], o[1] - m[1]) > 350)) mesas.push(m);
      }
      terrain = {type, base: Math.round(rng.range(20, 30)), mesas};
    } else if (type === "volcano") {
      coast = true;
      home = strip(rng, [-200, 200]);
      // The cone stands to the north, away from the runway and its circuit.
      const angle = rng.range(Math.PI * 1.1, Math.PI * 1.9), reach = rng.range(650, 800);
      terrain = {type, coast: [rng.int(-100, 100), rng.int(-170, 0), rng.int(1150, 1300), rng.int(1000, 1150)],
        cone: [Math.round(Math.cos(angle) * reach), Math.round(Math.sin(angle) * reach) - 350, rng.int(550, 700), rng.int(550, 700)],
        summit: rng.int(380, 560), craterDepth: rng.int(220, 300)};
    } else {
      coast = true;
      const coastX = rng.int(220, 320);
      home = strip(rng, [-320, coastX - 270]);
      terrain = {type, coastX, inland: [rng.int(400, 500), rng.int(1050, 1200), rng.int(80, 110)]};
    }
    // The runway sits at the height the ground around it already has, so it needs no cutting.
    home.y = type === "cliffs" ? 40 : type === "volcano" ? 22 : terrain.base + 4;
    const first = rng.pick(FIRST), name = first + " " + rng.pick(KINDS[type]);
    return window.CapeFlight.landscape({
      id: "daily", daily: false, name, region: "Today's flight", rank: "Daily", scene: "Flight over " + name, terrain, coast,
      vegetation: look.vegetation, treeDensity: look.treeDensity, seed: rng.int(1, 9999), sky: look.sky, haze: look.haze,
      ground: look.ground, sea: look.sea, light: look.light, runwayName: first + " Field", homeStrip: home, layouts: [[]]
    });
  }

  /** One candidate loop: ring positions [x, z] and the seeded clearance of each ring above the terrain. */
  function candidate(rng) {
    const base = rng.range(...BASE), start = rng() * Math.PI * 2, turn = rng() < .5 ? 1 : -1;
    // Eleven slots round the loop: ten rings and a gap where the plane starts and leaves to land.
    const points = [];
    for (let i = 0; i < RINGS; i++) {
      const angle = start + turn * (i + rng.range(-.25, .25)) / (RINGS + 1) * Math.PI * 2;
      const r = base * rng.range(.84, 1.08);
      points.push([r * Math.cos(angle), r * Math.sin(angle), rng.range(...CLEARANCE)]);
    }
    return points;
  }

  /** Raise the rings over the terrain, then raise both ends of any leg that would pass too close to it. */
  function lift(points, heightAt) {
    // A ring clears the highest ground within 60 m of it.
    const ground = (x, z) => {
      let top = heightAt(x, z);
      for (let k = 0; k < 8; k++) top = Math.max(top, heightAt(x + 60 * Math.cos(k * Math.PI / 4), z + 60 * Math.sin(k * Math.PI / 4)));
      return Math.max(.12, top);
    };
    const rings = points.map(([x, z, clearance]) => [x, ground(x, z) + clearance, z]);
    // Raising a leg's ends only lifts its neighbours too, so one pass leaves every leg clear.
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1], b = rings[i], length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      // Sample along the leg and across it, out to DRIFT either side.
      const sx = -(b[2] - a[2]) / length, sz = (b[0] - a[0]) / length;
      let short = 0;
      for (let d = 0; d <= length; d += 10) {
        const f = d / length, x = a[0] + (b[0] - a[0]) * f, z = a[2] + (b[2] - a[2]) * f;
        for (let side = -DRIFT; side <= DRIFT; side += DRIFT / 4)
          short = Math.max(short, Math.max(.12, heightAt(x + sx * side, z + sz * side)) + LINE_CLEARANCE - (a[1] + (b[1] - a[1]) * f));
      }
      if (short > 0) { a[1] += short + .5; b[1] += short + .5; }
    }
    return rings.map(r => r.map(v => Math.ceil(v * 10) / 10));
  }

  /** The leg lengths, turns and spacing of a route, and the whole flight's length. */
  function measure(rings, spawn, touchdown) {
    const flat = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2]);
    let ringPath = 0, sharpest = 0, closest = Infinity, nearest = Infinity;
    for (let i = 1; i < rings.length; i++) {
      ringPath += flat(rings[i - 1], rings[i]);
      closest = Math.min(closest, flat(rings[i - 1], rings[i]));
      if (i + 1 < rings.length) {
        const a = Math.atan2(rings[i][0] - rings[i - 1][0], rings[i - 1][2] - rings[i][2]);
        const b = Math.atan2(rings[i + 1][0] - rings[i][0], rings[i][2] - rings[i + 1][2]);
        sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))));
      }
      for (let j = 0; j < i - 1; j++) nearest = Math.min(nearest, flat(rings[j], rings[i]));
    }
    const flight = flat(spawn, rings[0]) + ringPath + flat(rings.at(-1), touchdown);
    return {ringPath, flight, sharpest, closest, nearest, seconds: flight / CRUISE,
      reach: Math.max(...rings.map(r => Math.hypot(r[0], r[2])))};
  }

  /** Whether a route flies: a full three minutes, no sharp turns, rings well apart and on the map, and a clear way
   *  from the last ring round the landing circuit. */
  function check(m) {
    return m.seconds >= MIN_SECONDS && m.sharpest <= MAX_TURN && m.closest >= SPACING && m.nearest >= GAP && m.reach <= LIMIT &&
      m.circuit >= LINE_CLEARANCE && m.departure >= 0;
  }

  /**
   * After a runway start the plane lifts off near the middle of the runway and turns for the first ring. The
   * least margin (metres) on a straight line from there to the ring over a climb that needs 8% of the distance
   * flown, up to LINE_CLEARANCE; below zero, something stands in the way.
   */
  function climbOut(course, first, heightAt) {
    const s = course.homeStrip, from = [s.x, s.y + 10, s.z], length = Math.hypot(first[0] - from[0], first[2] - from[2]);
    let least = Infinity;
    for (let d = 0; d <= length; d += 10) {
      const f = d / length, x = from[0] + (first[0] - from[0]) * f, z = from[2] + (first[2] - from[2]) * f;
      const room = from[1] + (first[1] - from[1]) * f - Math.max(.12, heightAt(x, z));
      least = Math.min(least, room - Math.min(LINE_CLEARANCE, d * .08));
    }
    return least;
  }

  /** The landing circuit's points up to the turn onto final, worked out as landing.js does (patternPoint). */
  function circuit(course, last, heightAt) {
    const s = course.homeStrip, c = Math.cos(s.angle), n = Math.sin(s.angle);
    const along = (d, y) => [s.x + n * d, y, s.z + c * d];
    const side = Math.sign((last[0] - s.x) * c - (last[2] - s.z) * n) || 1;
    const points = [];
    for (const w of course.approach) {
      if (w.touchdown) break;
      if (w.point) points.push(w.point.slice());
      else if (w.pattern) {
        const [offset, d, height] = w.pattern, p = along(d, s.y + height);
        p[0] += side * offset * c; p[2] -= side * offset * n;
        p[1] = Math.max(p[1], heightAt(p[0], p[2]) + 65);
        points.push(p);
      } else points.push(along(w.final[0], s.y + w.final[1]));
    }
    return points;
  }

  /** The least clearance (metres) under straight legs through `points`. */
  function legClearance(points, heightAt) {
    let least = Infinity;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1], b = points[k], length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      for (let d = 0; d <= length; d += 10) {
        const f = length ? d / length : 0;
        least = Math.min(least, a[1] + (b[1] - a[1]) * f - Math.max(.12, heightAt(a[0] + (b[0] - a[0]) * f, a[2] + (b[2] - a[2]) * f)));
      }
    }
    return least;
  }

  /**
   * Today's route over a course (today's world): { route: [[x, y, z] x 10], spawn: [x, y, z], ...measure }. The
   * same day always gives the same route; `fallback` is true only if no candidate passed (then the last one is
   * used, lifted clear of the terrain).
   */
  function generate(day, heightAt, course) {
    const touchdown = [course.homeStrip.x, 0, course.homeStrip.z];
    const rng = BDR.rng(BDR.hash("ringgen:" + day));
    let rings, spawn, m;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      rings = lift(candidate(rng), heightAt);
      const [a, b] = rings, along = Math.hypot(b[0] - a[0], b[2] - a[2]);
      spawn = [a[0] - (b[0] - a[0]) / along * LEAD_IN, a[1], a[2] - (b[2] - a[2]) / along * LEAD_IN];
      spawn[1] = Math.max(spawn[1], heightAt(spawn[0], spawn[2]) + 60);
      m = measure(rings, spawn, touchdown);
      m.circuit = legClearance([rings.at(-1), ...circuit(course, rings.at(-1), heightAt)], heightAt);
      m.departure = climbOut(course, rings[0], heightAt);
      if (check(m)) return {route: rings, spawn, ...m, attempt, fallback: false};
    }
    return {route: rings, spawn, ...m, attempt: ATTEMPTS, fallback: true};
  }

  /** The day's entry after another finished course. */
  function record(entry, result) {
    if (!entry) return {seconds: result.seconds, pace: result.pace, flights: 1};
    return {seconds: Math.min(entry.seconds, result.seconds), pace: Math.max(entry.pace, result.pace), flights: entry.flights + 1};
  }

  /** History with a day's entry set, oldest entries dropped past KEEP_DAYS. */
  function withEntry(history, day, entry) {
    const next = {...history, [day]: entry};
    for (const old of Object.keys(next).sort().slice(0, Math.max(0, Object.keys(next).length - KEEP_DAYS))) delete next[old];
    return next;
  }

  /** One calendar day back from a "YYYY-MM-DD" key (plain calendar arithmetic, as in Racing). */
  function previousDay(day) {
    let [y, m, d] = day.split("-").map(Number);
    if (--d < 1) {
      if (--m < 1) { m = 12; y--; }
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      d = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    }
    const pad = n => String(n).padStart(2, "0");
    return y + "-" + pad(m) + "-" + pad(d);
  }

  const valid = e => e && Object.keys(e).length === 3 && Number.isFinite(e.seconds) && e.seconds >= 30 && e.seconds <= 3600 &&
    Number.isFinite(e.pace) && e.pace > 0 && e.pace <= 150 && Number.isInteger(e.flights) && e.flights >= 1;

  /** Keeps only well-formed entries from a stored record. */
  function normalize(stored) {
    const out = {};
    if (!stored || typeof stored !== "object") return out;
    for (const day of Object.keys(stored)) if (BDR.isDayKey(day) && valid(stored[day])) out[day] = stored[day];
    return out;
  }

  const average = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;

  /**
   * streak: days in a row with a finished course, up to today (or up to yesterday while today's is still to
   * come). best: the longest streak. The pace trend compares the last TREND_DAYS flown days with the TREND_DAYS
   * before them (higher is better).
   */
  function stats(history, today) {
    const days = Object.keys(history || {}).filter(d => BDR.isDayKey(d) && valid(history[d])).sort(), has = new Set(days);
    let streak = 0;
    for (let d = has.has(today) ? today : previousDay(today); has.has(d); d = previousDay(d)) streak++;
    let best = 0, run = 0, prev = null;
    for (const day of days) {
      run = prev && previousDay(day) === prev ? run + 1 : 1;
      best = Math.max(best, run);
      prev = day;
    }
    const recent = days.slice(-TREND_DAYS), before = days.slice(-2 * TREND_DAYS, -TREND_DAYS);
    const pace = list => average(list.map(d => history[d].pace));
    return {streak, best, days: days.length, today: history?.[today] ?? null,
      flights: days.reduce((sum, d) => sum + history[d].flights, 0),
      pace: pace(recent), paceBefore: before.length ? pace(before) : null,
      recent: recent.map(d => ({day: d, seconds: history[d].seconds}))};
  }

  const KNOTS = 1.94384;
  const clock = s => Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");

  /** Lines for the result panel: streak, recent times and how the pace is going. The first is the setup line. */
  function summary(history, today) {
    const s = stats(history, today);
    if (!s.days) return ["Finish today's course to start a streak."];
    const lines = [s.streak ? "Streak: " + s.streak + (s.streak === 1 ? " day" : " days") + " in a row (best " + s.best + ")."
      : "No streak running (best " + s.best + "). Fly today to start one."];
    lines.push("Recent: " + s.recent.map(r => clock(r.seconds)).join(" · ") + ".");
    const trend = s.paceBefore === null || Math.abs(s.pace - s.paceBefore) < .05 * s.paceBefore ? "steady"
      : s.pace > s.paceBefore ? "getting better" : "slipping a little";
    lines.push("Ring pace " + Math.round(s.pace * KNOTS) + " kt, " + trend + ".");
    lines.push(s.days + (s.days === 1 ? " day" : " days") + " flown.");
    return lines;
  }

  return {RINGS, MIN_SECONDS, world, generate, circuit, check, measure, record, withEntry, previousDay, normalize, stats,
    summary, clock};
})();
