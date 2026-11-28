"use strict";

// Flying's side of the hangar: the app object that game/hangarview.js (Racing's garage screen) expects, the
// upgraded plane spec, and mission credits paid by result on Racing's table.
window.CapeFlight.createHangar = function (game) {
  const state = game.state;
  const {$, saves, fleet, aircraft} = game.setup;
  const saved = saves.initial;
  const C = BDR.data.credits;
  const reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const credits = Number.isInteger(saved.credits) ? Math.min(Math.max(saved.credits, 0), C.max) : 0;
  let open = false;
  /** Today as a local calendar day, "YYYY-MM-DD", as the native store counts it. */
  const localDay = (date = new Date()) =>
    date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  const writes = []; // purchases still being saved

  const app = {
    choice: {car: aircraft},
    planeName: (id) => fleet[id].name,
    // One upgrade a day (the native store enforces it too), so the hangar lasts.
    garage: {credits, upgrades: BDR.garage.normalize(saved.upgrades),
      lastUpgradeDay: typeof saved.lastUpgradeDay === "string" ? saved.lastUpgradeDay : "",
      get upgradedToday() { return this.lastUpgradeDay === localDay(); }},
    math: {get level() { return state.math.level; }, get recent() { return state.math.recent; }, get answered() { return state.math.answered; }},
    reduceMotion, camera: game.graphics.camera, time: 0,
    session: {
      carModel: game.aircraft.plane,
      get car() { const p = game.physics.pos; return {heading: state.heading, x: p.x, y: p.y, z: p.z}; },
    },
    setMode(mode) {
      open = mode === "garage";
      document.body.dataset.hangar = String(open);
      $("hangar").hidden = !open;
      if (!open) game.effects.syncPose(0, true);
    },
    setup: {
      fill() {
        game.setup.updateLocks(); $("hangarOpen").focus?.();
        // The plane on the page was built before the purchase: reload once the saves finish so it flies upgraded.
        if (writes.length && window.location?.reload) Promise.all(writes.splice(0)).then(() => window.location.reload());
      },
    },
    answered(right) { game.missions.recordMathAnswer(right); },
    /** Planes and courses unlocked by the drill just finished, said once (flights list theirs at the end). */
    unlockNote() {
      const unlocked = state.flightUnlocks.splice(0);
      return unlocked.length ? " · Unlocked: " + unlocked.join(", ") : "";
    },
    earn(n) {
      app.garage.credits = Math.min(C.max, app.garage.credits + n);
      saves.set("credits", app.garage.credits);
    },
    buyUpgrade(planeId, partId) {
      if (app.garage.upgradedToday) return false;
      const result = BDR.garage.buy(app.garage.upgrades[planeId], partId, app.garage.credits, app.math.level);
      if (!result) return false;
      app.garage.lastUpgradeDay = localDay();
      app.garage.credits = result.credits;
      app.garage.upgrades[planeId] = result.owned;
      writes.push(saves.set("credits", result.credits), saves.set("upgrades", {[planeId]: result.owned}));
      return true;
    },
  };
  const view = BDR.createHangarView(app, document);

  /** A landing score as a result: gold, silver or bronze, or simply finished. */
  function medal(points) {
    const m = C.medals;
    return points >= m.gold ? "gold" : points >= m.silver ? "silver" : points >= m.bronze ? "bronze" : "finished";
  }
  /** Pay once per flight for its result and say so under the result. Practice landings pay nothing. */
  function award(result) {
    if (state.awarded || state.practice) return 0;
    state.awarded = true;
    const n = BDR.garage.resultCredits(result);
    app.earn(n);
    $("panelMsg").textContent += " · " + BDR.t("raceCredits", {n});
    return n;
  }

  return {app, view, medal, award, get open() { return open; }};
};
