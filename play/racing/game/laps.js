// Lap timing: start line and ten checkpoints crossed in order. Leaving the road never cancels a lap: the grass
// is slower anyway, and the checkpoints stop a shortcut across the infield.
(function () {
  "use strict";
  const CHECKPOINTS = 10;

  /** options.quiet: no events (computer cars). */
  function createLapTimer(track, options) {
    const opts = options || {};
    const L = track.length;
    const t = {
      started: false, startTime: 0, lap: 0, laps: [], best: null, current: 0,
      next: 1, awaitLine: false, finished: false, splits: [], lastSplit: null, prev: null, backward: false,
    };

    /** Distance travelled from the start line, 0..L. */
    const progress = (s) => (track.closed ? BDR.math.wrap(s - track.startS, L) : s - track.startS);

    function beginLap(time) {
      t.started = true;
      t.startTime = time;
      t.lap += 1;
      t.next = 1;
      t.splits = [];
      if (!opts.quiet) BDR.emit("lapStart", t);
    }

    function finishLap(time) {
      const ms = Math.round((time - t.startTime) * 1000);
      const valid = t.next === CHECKPOINTS;
      const record = { lap: t.lap, ms, valid, missed: t.next !== CHECKPOINTS, splits: t.splits.slice() };
      t.laps.push(record);
      if (valid && (t.best === null || ms < t.best)) t.best = ms;
      if (!opts.quiet) BDR.emit("lap", record, t);
      return record;
    }

    return {
      state: t,
      CHECKPOINTS,
      /** Start the clock now (standing starts, rally stages). A car on a grid behind the line must cross it first. */
      go(time, car) {
        beginLap(time);
        t.awaitLine = !!(car && track.closed && progress(car.s) > L / 2);
        if (car) t.prev = progress(car.s);
      },
      update(car, time) {
        const d = progress(car.s);
        t.current = t.started ? time - t.startTime : 0;
        if (t.prev === null) {
          t.prev = d;
          return null;
        }
        const prev = t.prev;
        t.prev = d;
        if (t.finished) return null;
        let event = null;
        const jump = d - prev;
        if (track.closed && Math.abs(jump) > L / 2) {
          if (jump < 0) {
            // Forward across the line.
            if (t.backward) t.backward = false;
            else if (!t.started) beginLap(time);
            else if (t.awaitLine) t.awaitLine = false; // standing start from a grid behind the line
            else {
              event = finishLap(time);
              beginLap(time);
            }
          } else {
            t.backward = true; // reversed back over the line; nothing counts until it is recrossed
          }
          return event;
        }
        if (!t.started || t.backward) return null;
        // A jump along the track (a respawn or reset) never earns a checkpoint.
        if (Math.abs(jump) > 25) return null;
        // Checkpoints: each at a tenth of the lap, crossed going forward, strictly in order.
        const cp = (t.next * L) / CHECKPOINTS;
        if (t.next < CHECKPOINTS && prev < cp && d >= cp) {
          const split = Math.round((time - t.startTime) * 1000);
          t.splits.push(split);
          t.lastSplit = { index: t.next, ms: split };
          if (!opts.quiet) BDR.emit("checkpoint", t.next, split, t);
          t.next += 1;
        }
        if (!track.closed && d >= L - 0.5) {
          event = finishLap(time);
          t.finished = true;
        }
        return event;
      },
    };
  }

  BDR.createLapTimer = createLapTimer;
  BDR.laps = { CHECKPOINTS };
})();
