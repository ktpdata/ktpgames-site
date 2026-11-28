// Boot and frame loop. Simulation runs at a fixed 1/120 s step accumulated from frame time.
(function () {
  "use strict";
  const STEP = 1 / 120;
  /** Longest frame we accept; a stall longer than this is dropped rather than simulated. */
  const MAX_FRAME = 0.1;

  /** Remember whether the player last used touch (the default) or a keyboard, for the focus ring. */
  BDR.trackInputKind = function (doc) {
    doc.body.dataset.input = "touch";
    if (!doc.addEventListener) return;
    doc.addEventListener("pointerdown", () => (doc.body.dataset.input = "touch"), true);
    doc.addEventListener("keydown", () => (doc.body.dataset.input = "keyboard"), true);
  };

  BDR.boot = function (env) {
    const doc = env.document || document;
    const $ = (id) => doc.getElementById(id);
    const body = doc.body;
    BDR.applyStrings(doc);
    BDR.trackInputKind(doc);
    BDR.today = env.today;

    const reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const input = BDR.createInput();
    BDR.bindControls(input, doc);
    const pedals = BDR.createPedalMover(doc, input);

    // Renderer and an empty scene.
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    $("scene").appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const lights = { hemi: new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.1), sun: new THREE.DirectionalLight(0xffffff, 1.4) };
    lights.sun.position.set(-80, 120, 60);
    scene.add(lights.hemi, lights.sun);
    scene.environment = BDR.carModel.environment(THREE, renderer);
    const camera = new THREE.PerspectiveCamera(BDR.camera.BASE_FOV, 16 / 9, 0.3, 4000);
    function resize() {
      const w = window.innerWidth || 852, h = window.innerHeight || 393;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    window.addEventListener("resize", resize);
    resize();

    // App state.
    const app = (BDR.app = { mode: "setup", active: true, input, scene, camera, renderer, reduceMotion, time: 0, THREE, doc, lights, pedals });
    body.dataset.mode = app.mode;
    const hud = (app.hud = BDR.createHud(doc));
    const chase = (app.chase = BDR.createChase(camera, reduceMotion));
    app.pitStop = BDR.createPitStop(doc);
    app.progress = { school: 0, bests: {}, freedom: 0 };
    app.math = BDR.quiz.normalize(null);
    // The highest math level reached: the native store raises it from mathProgress; the page keeps the same here.
    app.highestMathLevel = 1;
    // Learning Mode (a parent setting, on unless a parent turns it off): upgrade steps open with the math level.
    app.learningMode = true;
    // Daily race results by day (game/dailyrace.js), saved through the native store.
    app.dailyRaces = {};
    // Garage: credits and per-car upgrades, saved through the native store.
    // One upgrade a day (the native store enforces it too), so the garage lasts: lastUpgradeDay is a BDR.dayKey.
    app.garage = { credits: 0, upgrades: BDR.garage.normalize(null), lastUpgradeDay: "",
      get upgradedToday() { return !!BDR.today && this.lastUpgradeDay === BDR.dayKey(BDR.today()); } };
    app.earn = function (n) {
      if (!n) return;
      app.garage.credits = Math.min(BDR.data.credits.max, app.garage.credits + n);
      BDR.store.set("credits", app.garage.credits);
    };
    /** Buy the next step of a part for a car. Refused (false) without enough credits or math level, or when
     *  today's upgrade is already bought. */
    app.buyUpgrade = function (carId, partId) {
      if (app.garage.upgradedToday) return false;
      const done = BDR.garage.buy(app.garage.upgrades[carId], partId, app.garage.credits, BDR.garage.unlockLevel(app));
      if (!done) return false;
      app.garage.credits = done.credits;
      app.garage.upgrades[carId] = done.owned;
      if (BDR.today) app.garage.lastUpgradeDay = BDR.dayKey(BDR.today());
      // Credits are spent only once the store has taken the upgrade (it refuses a second one the same day).
      const credits = app.garage.credits;
      BDR.store.set("upgrades", { [carId]: done.owned }).then((stored) => stored && BDR.store.set("credits", credits));
      return true;
    };
    /** Record one math answer, save the player's level, and tell the setup screen if it moved. */
    app.answered = function (right) {
      app.math = BDR.quiz.record(app.math, right);
      app.highestMathLevel = Math.max(app.highestMathLevel, app.math.level);
      BDR.store.set("mathProgress", { level: app.math.level, recent: app.math.recent, answered: app.math.answered });
      if (app.math.moved) {
        BDR.emit("mathLevel", app.math.level, app.math.moved);
        setup.fill();
      }
    };
    app.choice = BDR.setup.normalize({}, app.progress);
    app.session = BDR.createSession(app);
    app.run = BDR.modes.createRun(app);
    BDR.on("track", (session) => hud.setTrack(session.track));

    /** Rebuild whatever the current choice changed, then line the car up at the start. */
    function applyChoice() {
      app.session.load(app.choice);
      input.setAutoGas(app.choice.autoGas);
      $("throttle").hidden = app.choice.autoGas;
      body.classList.toggle("autogas", app.choice.autoGas);
      BDR.bridge.post("sensitivity", { level: app.choice.sensitivity });
      if (app.device === "iPad") BDR.bridge.post("tiltPreference", { enabled: app.choice.tiltOnIPad });
      BDR.emit("choice", app.choice);
      prepareRun();
    }
    /** Put the car(s) on the road ready to go and reset the clock. */
    function prepareRun() {
      app.pitStop.close();
      app.run.start();
      chase.snap(app.session.car, app.session.track);
    }
    app.prepareRun = prepareRun;
    app.mapDots = () => {
      const car = app.session.car, ghost = app.run.ghostPose();
      const dots = [{ x: car.x, z: car.z, kind: "player" }];
      if (ghost) dots.push({ x: ghost.x, z: ghost.z, kind: "ghost" });
      return dots.concat(app.run.otherDots ? app.run.otherDots() : []);
    };
    app.device = "phone";
    BDR.on("native:device", (m) => {
      app.device = m.kind;
      body.dataset.device = m.kind;
      if (m.kind === "iPad") BDR.bridge.post("tiltPreference", { enabled: app.choice.tiltOnIPad });
      setup.fill();
    });
    const setup = (app.setup = BDR.setup.createSetup(app, doc, applyChoice));
    app.garageView = BDR.createGarageView(app, doc);
    app.parents = BDR.createParents(app, doc);
    applyChoice();
    setup.fill();
    // Saved state first; then, on a first launch, the parent notice (game/parents.js).
    app.ready = setup.restore().then(() => app.parents.start());

    BDR.on("split", (index, ms, delta) => {
      const text = BDR.t("splitN", { n: index, time: BDR.math.formatTime(ms) });
      hud.toast(delta === null ? text : text + "  " + BDR.math.formatGap(delta));
    });
    BDR.on("stageDone", (record, previous) => {
      const time = BDR.math.formatTime(record.ms);
      const message = !record.valid ? BDR.t("missedCheckpoint")
        : previous === null ? BDR.t("stageTime", { time }) : BDR.t("stageTimeVs", { time, gap: BDR.math.formatGap(record.ms - previous) });
      app.finish(BDR.t("stageDone"), message);
    });

    BDR.on("lap", (record, t) => {
      if (app.run.rules && app.run.rules.splits) return;
      if (record.missed) hud.toast(BDR.t("missedCheckpoint"));
      else if (t.best === record.ms) hud.toast(BDR.t("newBest", { time: BDR.math.formatTime(record.ms) }));
      else hud.toast(BDR.t("lapDone", { time: BDR.math.formatTime(record.ms) }));
    });

    function setMode(mode) {
      app.mode = mode;
      body.dataset.mode = mode;
      if (mode === "driving") BDR.bridge.post("driving");
      else BDR.bridge.post("stopped");
      if (mode !== "driving") input.releaseAll();
    }
    app.setMode = setMode;
    function showOverlay(title, message) {
      $("overlayTitle").textContent = title;
      $("overlayMsg").textContent = message;
    }
    function pause() {
      if (app.mode !== "driving") return;
      showOverlay(BDR.t("paused"), BDR.t("holdLikeWheel"));
      setMode("paused");
    }
    app.pause = pause;
    /** End of a run: show the result with Restart and Setup, plus an optional next step. */
    let nextAction = null;
    app.finish = function (title, message, next) {
      showOverlay(title, message);
      nextAction = next ? next.run : null;
      $("overlayNext").hidden = !next;
      if (next) $("overlayNext").textContent = next.label;
      $("overlayRestart").textContent = BDR.t(next ? "tryAgain" : "restart");
      setMode("finished");
    };
    $("overlayNext").addEventListener("click", () => nextAction && nextAction());

    BDR.on("raceStart", () => hud.toast(BDR.t("go")));
    BDR.on("pedalLift", () => hud.toast(BDR.t("pedalLift")));
    BDR.on("pedalsMoved", () => setup.fill());
    $("resetPedals").addEventListener("click", () => pedals.reset());
    // A crash ends whatever run is going: no flash, no shake, just the result panel.
    BDR.on("crash", (kind) => app.finish(BDR.t("crashed"), BDR.t("crash." + kind)));
    BDR.on("native:leaderboardStatus", (m) => m.message && hud.toast(m.message));
    BDR.on("raceFinished", (place, field, info) => {
      const penalty = (info && info.penalty) || 0;
      const ms = (app.time - app.run.race.state.startTime + penalty) * 1000;
      const time = BDR.math.formatTime(ms);
      const earned = BDR.garage.raceCredits(place);
      app.earn(earned);
      let message = BDR.t("raceResult", { place, field, time }) + (penalty ? "\n" + BDR.t("missedPit", { s: penalty }) : "") +
        (earned ? "\n" + BDR.t("raceCredits", { n: earned }) : "");
      if (app.run.rules.generated) message += "\n" + recordDailyRace(place, ms).join("\n");
      else BDR.store.set("raceWins", { [app.session.trackId + "/" + app.session.layoutId]: place });
      app.finish(BDR.t(place === 1 ? "raceWon" : "raceDone"), message);
    });
    /** Save today's daily race result; returns the streak and trend lines for the result panel. */
    function recordDailyRace(place, ms) {
      const day = BDR.dayKey(BDR.today()), track = app.session.track;
      const lapMs = app.session.timer.state.laps.map((l) => l.ms).filter((x) => x > 0);
      const speed = lapMs.length ? track.length / (Math.min(...lapMs) / 1000) : 0;
      const entry = BDR.dailyRace.record(app.dailyRaces[day], { place, ms: Math.round(ms), speed: Math.round(speed * 100) / 100 });
      app.dailyRaces = BDR.dailyRace.withEntry(app.dailyRaces, day, entry);
      BDR.store.set("dailyRaces", { [day]: entry });
      return BDR.dailyRace.summary(app.dailyRaces, day);
    }
    // Pit row: the stop's questions use the player's math level (from the save store, level 1 until then).
    BDR.on("pitAhead", (side) => hud.toast(BDR.t("pitAhead", { side: BDR.t("side." + side) })));
    BDR.on("pitIn", () => hud.toast(BDR.t("pitLane")));
    BDR.on("pitBox", (stop) => app.pitStop.start({ level: () => app.math.level, seed: BDR.hash(stop.seed + "/" + Math.floor(app.wallMs || 0)), done: stop.done }));
    // Every answer moves the adaptive math level, which is saved per player.
    BDR.on("pitAnswer", (right) => app.answered(right));
    BDR.on("pitOut", (summary) => hud.toast(summary ? BDR.t("pitSummary", { time: BDR.math.formatTime(summary.time * 1000), right: summary.right, total: summary.total }) : BDR.t("pitOut")));

    BDR.on("lessonResult", (lesson, verdict) => {
      const index = BDR.data.lessons.indexOf(lesson);
      const nextLesson = BDR.data.lessons[index + 1];
      if (index + 1 === app.progress.school + 1) {
        app.progress.school = index + 1;
        BDR.store.set("schoolCleared", index + 1);
        setup.updateDriver();
      }
      const next = nextLesson ? { label: BDR.t("nextLesson"), run: () => {
        setup.change("track", nextLesson.track);
        prepareRun();
        drive();
      } } : null;
      // Lessons are never failed: well driven, plus a tip for next time when there is one.
      const message = (nextLesson ? BDR.t(verdict.reason) : BDR.t("schoolComplete")) +
        (verdict.tip ? "\n" + BDR.t("schoolTip", { tip: BDR.t(verdict.tip) }) : "");
      app.finish(BDR.t("lessonPassed"), message, next);
      setup.fill();
    });
    function drive() {
      if (!app.active) return;
      input.reset();
      setMode("driving");
    }

    BDR.on("fallback", (on) => body.classList.toggle("fallback", on));
    body.classList.toggle("fallback", input.state.fallback);
    BDR.on("active", (value) => {
      app.active = value;
      if (!value) pause();
    });

    $("start").addEventListener("click", () => {
      setup.save();
      prepareRun();
      drive();
    });
    $("overlayAction").addEventListener("click", drive);
    $("overlayRestart").addEventListener("click", () => {
      $("overlayNext").hidden = true;
      prepareRun();
      drive();
    });
    $("overlaySetup").addEventListener("click", () => {
      prepareRun();
      setMode("setup");
    });
    $("pause").addEventListener("click", pause);
    $("recenter").addEventListener("click", () => BDR.bridge.post("recenter"));
    if (doc.addEventListener) doc.addEventListener("visibilitychange", () => doc.hidden && pause());

    // Frame loop.
    let last = null, acc = 0;
    function simulate(dt) {
      const driving = app.mode === "driving";
      input.update(dt, driving);
      if (!driving) return;
      app.time += dt;
      const { car, track } = app.session;
      if (!app.run.frozen()) {
        const model = app.run.model();
        // Steering help is for Arcade: the simulator's own tyre physics fight it.
        const aids = { track: app.choice.steerHelp && model === "arcade" ? track : null, road: track, freedom: app.progress.freedom, minSpeed: !(app.run.race && app.run.race.inPit) };
        const controls = BDR.physics.playerControls(car, app.run.controls(input.state), model, aids);
        BDR.physics.step(car, controls, track, dt, { model, gripMargin: app.session.gripMargin });
        car.distance = (car.distance || 0) + car.speed * dt;
      }
      app.run.step(app.time, dt);
      app.pitStop.step(dt);
    }
    function frame(ts) {
      app.wallMs = ts; // real time since the page opened: mixed into question seeds so every stop is different
      const seconds = ts / 1000;
      const dt = last === null ? 0 : Math.min(Math.max(seconds - last, 0), MAX_FRAME);
      last = seconds;
      acc += dt;
      while (acc >= STEP) {
        simulate(STEP);
        acc -= STEP;
      }
      const { car, track, carModel } = app.session;
      BDR.carModel.pose(carModel, car);
      app.session.poseGhost(app.run.ghostPose());
      if (app.run.race) app.run.race.pose();
      const left = app.run.countdownLeft();
      hud.countdown(left === null ? null : Math.ceil(left));
      if (app.mode === "driving") chase.update(car, track, dt);
      else if (app.mode === "setup") chase.snap(car, track);
      else if (app.mode === "garage") app.garageView.frame(dt);
      hud.update(app, dt);
      if (app.session.sky) app.session.sky.position.copy(camera.position);
      renderer.render(scene, camera);
      window.requestAnimationFrame(frame);
    }
    app.simulate = simulate;
    window.requestAnimationFrame(frame);
    BDR.bridge.post("ready");
    return app;
  };

  // Car models are parsed before the first frame, so every car is complete when it is built.
  if (!window.BDR_TEST) BDR.carModels.load(THREE).then(() => BDR.boot({ document, today: () => new Date() }), (error) => console.error(error));
})();
