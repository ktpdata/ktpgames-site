// Generated circuits: a new closed track for every day, the same for everyone on that day.
// The shape is a "star-shaped" loop (control points at increasing angles round a centre, each at its own
// distance), so it can never cross itself; candidates with corners too tight, or parts of the road too close
// to each other, are thrown away and the next one from the same seed is tried.
(function () {
  "use strict";
  const MIN_RADIUS = 24;        // metres: the tightest corner allowed
  const MIN_GAP = 34;           // metres between centre lines of parts of the road that are not neighbours
  const LENGTH = [1700, 3400];  // metres: shortest and longest lap
  const STRAIGHT = 140;         // metres of nearly straight road wanted for the start and grid
  const WIDTH = 12;             // road width, metres
  const ATTEMPTS = 60;

  const FIRST = ["Copper", "Falcon", "Granite", "Juniper", "Maple", "Silver", "Thunder", "Willow", "Cobalt", "Ember",
    "Harbor", "Meadow", "Raven", "Summit", "Timber", "Coral"];
  const SECOND = ["Ridge", "Loop", "Valley", "Park", "Point", "Hollow", "Springs", "Heights", "Bend", "Downs", "Ring", "Run"];

  /** Control points for one candidate: [x, z, height, width, bank]. */
  function candidate(rng) {
    const n = 9 + Math.floor(rng() * 6);
    const base = rng.range(250, 360);
    const radii = [], angles = [];
    for (let i = 0; i < n; i++) {
      angles.push(((i + rng.range(-0.3, 0.3)) / n) * Math.PI * 2);
      radii.push(base * rng.range(0.55, 1.15));
    }
    // Soften jumps between neighbouring radii a little so most corners flow.
    const soft = radii.map((r, i) => r * 0.6 + (radii[(i + n - 1) % n] + radii[(i + 1) % n]) * 0.2);
    const hills = [rng.range(0, 9), rng.range(0, 5)], phase = [rng() * 6.28, rng() * 6.28];
    return soft.map((r, i) => {
      const a = angles[i];
      const y = hills[0] * Math.sin(a + phase[0]) + hills[1] * Math.sin(2 * a + phase[1]);
      return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a)), Math.round(y * 10) / 10, WIDTH, 0];
    });
  }

  /** Whether a built track is drivable: corners not too tight, a sensible length, no road running too close. */
  function check(track) {
    if (track.length < LENGTH[0] || track.length > LENGTH[1]) return false;
    const s = track.samples, n = s.length;
    if (s.some((p) => Math.abs(p.curve) > 1 / MIN_RADIUS)) return false;
    const every = 3, near = Math.ceil((MIN_GAP * 2.5) / track.step);
    for (let i = 0; i < n; i += every) {
      for (let j = i + near; j < n; j += every) {
        if (n - (j - i) < near) continue; // neighbours across the start of the loop
        if (Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z) < MIN_GAP) return false;
      }
    }
    return true;
  }

  /** Where the start line goes: the end of the straightest stretch, so the grid sits on it. Fraction of the lap. */
  function startOf(track) {
    const s = track.samples, n = s.length, span = Math.ceil(STRAIGHT / track.step);
    let best = 0, bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      let score = 0;
      for (let k = 0; k < span; k++) score += Math.abs(s[(i - k + n) % n].curve);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return s[best].s / track.length;
  }

  /** The circuit for a day key ("2026-11-21"), as track data the session can load like an authored track. */
  function forDay(day) {
    const rng = BDR.rng(BDR.hash("trackgen:" + day));
    const regions = Object.keys(BDR.data.regions).filter((r) => r !== "proving");
    const region = rng.pick(regions);
    const name = rng.pick(FIRST) + " " + rng.pick(SECOND);
    let points = null;
    for (let attempt = 0; attempt < ATTEMPTS && !points; attempt++) {
      const p = candidate(rng);
      if (check(BDR.track.build({ closed: true, points: p }))) points = p;
    }
    // Fallback (never needed in testing): a plain rounded loop.
    if (!points) points = Array.from({ length: 12 }, (_, i) => [Math.round(300 * Math.cos(i * Math.PI / 6)), Math.round(220 * Math.sin(i * Math.PI / 6)), 0, WIDTH, 0]);
    const layout = { id: "circuit", name: "Circuit", closed: true, start: 0, verges: { left: "grass", right: "grass" }, vergeRuns: [],
      medals: {}, board: null, points };
    layout.start = startOf(BDR.track.build(layout));
    return { id: "daily-" + day, name, region, generated: true, day, layouts: [layout] };
  }

  const cache = {};
  function today() {
    const day = BDR.dayKey(BDR.today ? BDR.today() : null);
    return cache[day] || (cache[day] = forDay(day));
  }

  BDR.trackGen = { forDay, today, check, MIN_RADIUS, MIN_GAP, LENGTH };
})();
