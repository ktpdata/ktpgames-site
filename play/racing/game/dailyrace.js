// Daily race: today's generated circuit (game/trackgen.js) against the computer cars, with enough laps for a race
// of at least three minutes. Each day's result is kept so the player can see streaks and trends.
// History record (saved as "dailyRaces"): { "2026-11-21": { place, ms, speed, races } } where place is the day's
// best finish, ms the race time of that finish, speed the day's fastest lap in m/s (comparable across tracks),
// and races how many races were finished that day.
(function () {
  "use strict";
  const MIN_SECONDS = 180;     // the shortest race wanted
  const PACE = 0.9;            // share of a car's grip an average driver uses, for the lap estimate
  const KEEP_DAYS = 400;       // history entries kept
  const TREND_DAYS = 7;

  /** Laps for at least MIN_SECONDS, from an estimated lap time for the car on the track. */
  function laps(track, spec) {
    const line = { curve: track.samples.map((p) => p.curve) };
    const plan = BDR.ai.speedPlan(track, line, spec, PACE);
    let seconds = 0;
    for (const v of plan) seconds += track.step / Math.max(v, 1);
    return Math.max(2, Math.ceil(MIN_SECONDS / seconds));
  }

  /** The day's entry after another finished race. */
  function record(entry, result) {
    if (!entry) return { place: result.place, ms: result.ms, speed: result.speed, races: 1 };
    const better = result.place < entry.place || (result.place === entry.place && result.ms < entry.ms);
    return {
      place: better ? result.place : entry.place,
      ms: better ? result.ms : entry.ms,
      speed: Math.max(entry.speed, result.speed),
      races: entry.races + 1,
    };
  }

  /** History with today's entry set, oldest entries dropped past KEEP_DAYS. */
  function withEntry(history, day, entry) {
    const next = Object.assign({}, history, { [day]: entry });
    const days = Object.keys(next).sort();
    for (const old of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete next[old];
    return next;
  }

  /** Day keys are calendar dates; step one day back (plain calendar arithmetic: game code never uses Date). */
  function previousDay(day) {
    let [y, m, d] = day.split("-").map(Number);
    if (--d < 1) {
      if (--m < 1) {
        m = 12;
        y--;
      }
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      d = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    }
    const pad = (n) => String(n).padStart(2, "0");
    return y + "-" + pad(m) + "-" + pad(d);
  }

  function average(list) {
    return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
  }

  /**
   * Streaks and trends. streak: days in a row with a finished race, up to today (or up to yesterday while today's
   * race is still to come). best: longest streak ever. trend compares the last TREND_DAYS race days with the
   * TREND_DAYS before them (lower place is better, higher speed is better).
   */
  function stats(history, today) {
    const days = Object.keys(history || {}).filter((d) => BDR.isDayKey(d) && history[d] && history[d].races > 0).sort();
    const has = new Set(days);
    let streak = 0;
    let d = has.has(today) ? today : previousDay(today);
    while (has.has(d)) {
      streak++;
      d = previousDay(d);
    }
    let best = 0, run = 0, prev = null;
    for (const day of days) {
      run = prev && previousDay(day) === prev ? run + 1 : 1;
      best = Math.max(best, run);
      prev = day;
    }
    const recent = days.slice(-TREND_DAYS), before = days.slice(-2 * TREND_DAYS, -TREND_DAYS);
    const place = (list) => average(list.map((x) => history[x].place));
    const speed = (list) => average(list.map((x) => history[x].speed));
    return {
      streak, best, days: days.length, today: history && history[today] ? history[today] : null,
      wins: days.filter((x) => history[x].place === 1).length,
      races: days.reduce((sum, x) => sum + history[x].races, 0),
      avgPlace: place(recent), avgPlaceBefore: before.length ? place(before) : null,
      avgSpeed: speed(recent), avgSpeedBefore: before.length ? speed(before) : null,
      recent: recent.map((x) => ({ day: x, place: history[x].place })),
    };
  }

  /** Keeps only well-formed entries from a stored record. */
  function normalize(stored) {
    const out = {};
    if (!stored || typeof stored !== "object") return out;
    for (const day in stored) {
      const e = stored[day];
      if (BDR.isDayKey(day) && e && Number.isInteger(e.place) && e.place >= 1 && e.place <= 6 && typeof e.ms === "number" &&
        typeof e.speed === "number" && Number.isInteger(e.races) && e.races >= 1) out[day] = e;
    }
    return out;
  }

  const MPH = 2.23694;
  const ordinal = (n) => BDR.t("place." + n);

  /** Short lines for the setup screen and the result panel: streak, recent places, and how they are trending. */
  function summary(history, today) {
    const s = stats(history, today);
    if (!s.days) return [BDR.t("dailyRaceFirst")];
    const lines = [s.streak ? BDR.t(s.streak === 1 ? "dailyStreak1" : "dailyStreak", { n: s.streak, best: s.best }) : BDR.t("dailyStreakNone", { best: s.best })];
    lines.push(BDR.t("dailyRecent", { places: s.recent.map((r) => ordinal(r.place)).join(" · ") }));
    const trend = (now, before, lowerIsBetter) => {
      if (before === null || Math.abs(now - before) < 0.05 * Math.max(1, before)) return BDR.t("trendSame");
      return (now < before) === lowerIsBetter ? BDR.t("trendUp") : BDR.t("trendDown");
    };
    lines.push(BDR.t("dailyAvgPlace", { avg: s.avgPlace.toFixed(1), trend: trend(s.avgPlace, s.avgPlaceBefore, true) }));
    if (s.avgSpeed) lines.push(BDR.t("dailyPace", { mph: Math.round(s.avgSpeed * MPH), trend: trend(s.avgSpeed, s.avgSpeedBefore, false) }));
    lines.push(BDR.t("dailyTotals", { days: s.days, wins: s.wins }));
    return lines;
  }

  BDR.dailyRace = { laps, record, withEntry, stats, summary, normalize, previousDay, MIN_SECONDS };
})();
