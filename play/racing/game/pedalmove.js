// Movable pedals: on the pause screen, hold a pedal for a moment and it lifts, so it can be dragged to a better
// spot; let go to place it. (Never while driving: a held brake must stay a brake.) The gas pedal and the brake/drift column move separately. Positions are saved as fractions of the screen
// (centre x, centre y), so they survive rotation and fit any phone. "Reset pedals" on the setup screen puts
// them back.
(function () {
  "use strict";
  const HOLD_MS = 600;   // how long a press must last before the pedal lifts
  const SLOP = 12;       // px a finger may wander during that press
  const GROUPS = { gas: "pedalsGas", brake: "pedalsBrake" }; // element ids

  function createPedalMover(doc, input) {
    const win = doc.defaultView || window;
    const els = {};
    for (const id in GROUPS) els[id] = doc.getElementById(GROUPS[id]);
    let positions = {}, moving = null, press = null;

    function viewport() {
      return { w: win.innerWidth || 852, h: win.innerHeight || 393 };
    }

    /** Place a group with its centre at fractions (fx, fy) of the screen, kept fully on screen. */
    function place(id) {
      const el = els[id], p = positions[id];
      if (!el) return;
      if (!p) {
        el.style.left = el.style.top = el.style.right = el.style.bottom = "";
        return;
      }
      const { w, h } = viewport(), r = el.getBoundingClientRect();
      const x = Math.min(Math.max(p[0] * w - r.width / 2, 0), w - r.width);
      const y = Math.min(Math.max(p[1] * h - r.height / 2, 0), h - r.height);
      Object.assign(el.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
    }

    function lift(id) {
      press = null;
      moving = { id };
      input.releaseAll();
      els[id].querySelectorAll(".pedal").forEach((p) => p.classList.remove("held"));
      els[id].classList.add("moving");
      BDR.emit("pedalLift", id);
    }

    function drop() {
      if (!moving) return;
      els[moving.id].classList.remove("moving");
      moving = null;
      BDR.store.set("pedals", positions);
      BDR.emit("pedalsMoved", positions);
    }

    const mover = {
      /** Move a lifted group's centre to screen point (x, y). */
      dragTo(x, y) {
        if (!moving) return;
        const { w, h } = viewport();
        positions[moving.id] = [Math.min(Math.max(x / w, 0), 1), Math.min(Math.max(y / h, 0), 1)];
        place(moving.id);
      },
      lift,
      drop,
      get moving() {
        return moving && moving.id;
      },
      get positions() {
        return positions;
      },
      get custom() {
        return Object.keys(positions).length > 0;
      },
      /** Saved positions from the store (or none). */
      restore(saved) {
        positions = {};
        for (const id in GROUPS) {
          const p = saved && saved[id];
          if (Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && v >= 0 && v <= 1)) positions[id] = p;
        }
        for (const id in GROUPS) place(id);
      },
      reset() {
        positions = {};
        for (const id in GROUPS) place(id);
        BDR.store.set("pedals", positions);
        BDR.emit("pedalsMoved", positions);
      },
    };

    // Touch: iOS starts its own long-press gesture after about half a second and cancels the page's pointer
    // events, so the hold is tracked with touch events and touchstart's default is prevented (on the pause screen
    // only). Mouse and trackpad use pointer events.
    const paused = () => doc.body.dataset.mode === "paused";
    function startPress(id, x, y, touchId) {
      cancelPress();
      press = { id, x, y, touchId, timer: win.setTimeout(() => lift(id), HOLD_MS) };
    }
    function cancelPress() {
      if (press) win.clearTimeout(press.timer);
      press = null;
    }
    function moveTo(x, y) {
      if (moving) mover.dragTo(x, y);
      else if (press && Math.hypot(x - press.x, y - press.y) > SLOP) cancelPress();
    }
    function end() {
      cancelPress();
      drop();
    }
    const touchOf = (e, idValue) => [...(e.changedTouches || [])].find((t) => t.identifier === idValue);
    for (const id in GROUPS) {
      const el = els[id];
      if (!el) continue;
      el.addEventListener("touchstart", (e) => {
        if (!paused()) return;
        e.preventDefault();
        const t = e.changedTouches[0];
        startPress(id, t.clientX, t.clientY, t.identifier);
      }, { passive: false });
      el.addEventListener("pointerdown", (e) => {
        if (!paused() || e.pointerType !== "mouse") return;
        startPress(id, e.clientX, e.clientY, null);
      });
    }
    doc.addEventListener("touchmove", (e) => {
      const t = press ? touchOf(e, press.touchId) : moving ? e.changedTouches[0] : null;
      if (!t) return;
      if (moving) e.preventDefault();
      moveTo(t.clientX, t.clientY);
    }, { passive: false });
    doc.addEventListener("touchend", end);
    doc.addEventListener("touchcancel", end);
    doc.addEventListener("pointermove", (e) => e.pointerType === "mouse" && moveTo(e.clientX, e.clientY));
    doc.addEventListener("pointerup", (e) => e.pointerType === "mouse" && end());
    win.addEventListener("resize", () => {
      for (const id in GROUPS) place(id);
    });
    return mover;
  }

  BDR.createPedalMover = createPedalMover;
})();
