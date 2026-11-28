// The hangar screen, copied from Brain Drain Racing's game/garageview.js: the chosen plane turning slowly on its
// spot (still under Reduce Motion), its four upgrade bars, the player's credits and math level, and the Drill
// button. A drill is ten questions at the player's level with no timer: one credit per right answer, and every
// answer moves the adaptive math level. Flying's app adapter is hangar.js.
(function () {
  "use strict";
  const SPIN = 0.25;          // radians per second the plane turns
  const STILL_ANGLE = 0.65;   // the fixed three-quarter view under Reduce Motion

  function createHangarView(app, doc) {
    const $ = (id) => doc.getElementById(id);
    const U = BDR.data.upgrades;
    const answers = [0, 1, 2].map((i) => $("drillA" + i));
    let spin = 0, drill = null;

    function planeName() {
      return app.planeName(app.choice.car);
    }

    function render() {
      const owned = app.garage.upgrades[app.choice.car];
      $("hangarTitle").textContent = BDR.t("hangarTitle", { plane: planeName() });
      $("hangarCredits").textContent = BDR.t("credits", { n: app.garage.credits });
      const l = BDR.quiz.levelData(app.math.level);
      $("hangarMath").textContent = BDR.t("mathLevel", { level: l.level, name: l.name }) + " · "
        + BDR.t("mathDays", { a: app.math.answered || 0, q: BDR.quiz.questionsToMove(),
          d: Math.floor((app.math.answered || 0) / BDR.data.mathProgress.up.of), n: BDR.data.mathProgress.up.days });
      for (const part of U.parts) {
        const n = owned[part.id];
        const bar = $("bar-" + part.id);
        bar.setAttribute("aria-label", BDR.t("upgradeBar", { part: BDR.t("part." + part.id), n, total: U.steps }));
        [...Array(U.steps).keys()].forEach((k) => ($("bar-" + part.id + "-" + k).dataset.on = k < n ? "1" : "0"));
        const next = BDR.garage.nextStep(owned, part.id, app.garage.credits, app.math.level);
        const button = $("buy-" + part.id);
        // Flying: one upgrade a day. A step that also needs a higher math level says that instead.
        const tomorrow = app.garage.upgradedToday && next.reason !== "max" && next.reason !== "mathLevel";
        button.disabled = !next.ok || tomorrow;
        button.textContent = next.reason === "max" ? BDR.t("upgradeMax")
          : next.reason === "mathLevel" ? BDR.t("upgradeNeedsLevel", { level: next.level })
          : tomorrow ? BDR.t("upgradeTomorrow")
            : BDR.t("upgradeCost", { cost: next.cost });
        button.setAttribute("aria-label", next.reason === "max" ? BDR.t("upgradeMaxLabel", { part: BDR.t("part." + part.id) })
          : BDR.t("upgradeLabel", { part: BDR.t("part." + part.id), step: next.step, text: button.textContent }));
      }
    }

    function renderDrill() {
      const q = drill.question;
      $("drillCount").textContent = BDR.t("drillOf", { n: drill.index + 1, total: drill.total });
      $("drillQuestion").textContent = q.prompt;
      $("drillQuestion").setAttribute("aria-label", q.speech);
      answers.forEach((b, i) => {
        b.textContent = q.labels[i];
        b.setAttribute("aria-label", q.spoken[i]);
        b.disabled = false;
        b.dataset.state = "";
      });
      $("drillResult").textContent = "";
      $("drillResult").dataset.state = "";
      $("drillNext").hidden = true;
      if (answers[0].focus) answers[0].focus();
    }

    const view = {
      /** Show the hangar for the plane chosen on the setup screen. */
      open() {
        drill = null;
        $("drill").hidden = true;
        $("hangarMain").hidden = false;
        app.setMode("garage");
        render();
        if ($("hangarBack").focus) $("hangarBack").focus();
      },
      close() {
        drill = null;
        app.setMode("setup");
        app.setup.fill();
      },
      buy(partId) {
        if (app.buyUpgrade(app.choice.car, partId)) render();
      },
      /** Start a ten-question drill at the player's current level. */
      startDrill(seed) {
        const cfg = BDR.data.credits;
        drill = { index: 0, total: cfg.drillQuestions, right: 0, rng: BDR.rng(seed || BDR.hash("drill/" + app.time + "/" + app.garage.credits)),
          used: BDR.quiz.newSet() };
        drill.question = BDR.quiz.question(app.math.level, drill.rng, drill.used);
        $("hangarMain").hidden = true;
        $("drill").hidden = false;
        renderDrill();
      },
      get drill() {
        return drill;
      },
      answer(i) {
        if (!drill || drill.answered) return;
        const q = drill.question, right = q.choices[i] === q.answer;
        drill.answered = true;
        if (right) drill.right++;
        app.answered(right);
        if (right) app.earn(BDR.data.credits.perRightAnswer);
        answers.forEach((b, k) => {
          b.disabled = true;
          b.dataset.state = q.choices[k] === q.answer ? "answer" : k === i ? "wrong" : "";
        });
        $("drillResult").dataset.state = right ? "right" : "wrong";
        $("drillResult").textContent = right ? BDR.t("drillRight", { n: BDR.data.credits.perRightAnswer }) : BDR.t("drillWrong", { answer: BDR.quiz.show(q.answer) });
        const last = drill.index + 1 >= drill.total;
        $("drillNext").textContent = BDR.t(last ? "drillFinish" : "drillNext");
        $("drillNext").hidden = false;
        if ($("drillNext").focus) $("drillNext").focus();
      },
      /** No timer: the player moves on when ready. */
      next() {
        if (!drill || !drill.answered) return;
        drill.index++;
        drill.answered = false;
        if (drill.index >= drill.total) {
          const earned = drill.right * BDR.data.credits.perRightAnswer;
          drill = null;
          $("drill").hidden = true;
          $("hangarMain").hidden = false;
          render();
          $("hangarNote").textContent = BDR.t("drillDone", { right: earned / BDR.data.credits.perRightAnswer, n: earned }) +
            (app.unlockNote ? app.unlockNote() : ""); // Flying: planes and courses this drill unlocked
          return;
        }
        drill.question = BDR.quiz.question(app.math.level, drill.rng, drill.used);
        renderDrill();
      },
      /** Each frame while the hangar is open: turn the plane (or hold it still) and frame it from the side. */
      frame(dt) {
        const { carModel, car } = app.session;
        if (!carModel || !car) return;
        spin = app.reduceMotion ? STILL_ANGLE : spin + SPIN * dt;
        carModel.rotation.set(0, -car.heading + spin, 0, "YXZ");
        const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
        // The panel sits on the right, so the camera aims a little to the right of the plane to keep it in view.
        // A plane is about four times a car's size, so the camera stands four times as far.
        app.camera.up.set(0, 1, 0);
        app.camera.position.set(car.x + fx * 6 - rx * 30, car.y + 8, car.z + fz * 6 - rz * 30);
        app.camera.lookAt(car.x + fx * -9.6, car.y + 1.5, car.z + fz * -9.6);
      },
      render,
    };

    $("hangarOpen").addEventListener("click", () => view.open());
    $("hangarBack").addEventListener("click", () => view.close());
    $("drillStart").addEventListener("click", () => view.startDrill());
    $("drillNext").addEventListener("click", () => view.next());
    answers.forEach((b, i) => b.addEventListener("click", () => view.answer(i)));
    U.parts.forEach((p) => $("buy-" + p.id).addEventListener("click", () => view.buy(p.id)));
    return view;
  }

  BDR.createHangarView = createHangarView;
})();
