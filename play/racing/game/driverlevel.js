// Driver level: how far the player has come, from driving-school lessons passed and time-trial medals won. In
// Arcade without steering help, the car slows itself for hard turns and for corners it could not make (physics.js
// playerControls). Those corner limits loosen as the level rises and come off completely at the top, so a new
// driver always gets round and a good one is left to drive.
(function () {
  "use strict";
  const MEDAL_POINTS = { gold: 3, silver: 2, bronze: 1 };
  const FREE_AT = 40;   // points at which the corner limits are fully off
  const LEVELS = 10;    // levels shown to the player (1 at the start, 10 when the limits are off)

  /** The best medal for a lap time on a layout, or null. */
  function medalFor(layout, ms) {
    const m = layout.medals;
    if (!m || !(ms > 0)) return null;
    return ms <= m.gold ? "gold" : ms <= m.silver ? "silver" : ms <= m.bronze ? "bronze" : null;
  }

  /**
   * Points: one per lesson passed, plus the best time-trial medal on each layout in any car
   * (gold 3, silver 2, bronze 1). bests is the saved bestLaps record { "track/layout/car": ms }.
   */
  function points(school, bests) {
    let total = Math.max(0, school || 0);
    for (const t of BDR.data.tracks) {
      if (t.dev) continue;
      for (const layout of BDR.track.layoutsOf(t)) {
        let best = null;
        for (const car of BDR.data.cars) {
          const ms = bests && bests[t.id + "/" + layout.id + "/" + car.id];
          if (ms > 0 && (best === null || ms < best)) best = ms;
        }
        const medal = medalFor(layout, best);
        if (medal) total += MEDAL_POINTS[medal];
      }
    }
    return total;
  }

  /** 0 = full corner limits, 1 = none. */
  const freedom = (pts) => Math.min(1, Math.max(0, pts / FREE_AT));

  /** The level shown to the player, 1..LEVELS. */
  const level = (pts) => 1 + Math.round(freedom(pts) * (LEVELS - 1));

  BDR.driverLevel = { points, freedom, level, medalFor, FREE_AT, LEVELS };
})();
