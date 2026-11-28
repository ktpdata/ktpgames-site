// Parent Settings, behind a 4-digit parent PIN (or Face ID / Touch ID if the parent turned it on). Ported from
// Brain Drain Flying's parents.js: the PIN, its reset question and the device check live in the native shell
// (Shell/ParentCredentials.swift). A protected save needs a fresh native grant, and one write uses it up, so the
// page cannot change a protected setting on its own. Opening Settings asks for the PIN; each protected change asks
// again (Face ID makes that one look). On a first launch in the app, the parent notice explains Learning Mode and
// lets a parent keep it on or turn it off for an older driver.
(function () {
  "use strict";

  function createParents(app, doc) {
    const $ = (id) => doc.getElementById(id);
    const parts = ["parentNotice", "parentPin", "parentRecovery", "parentConfirmation", "parentSettings"];
    let digits = "", busy = false, submitPIN = null, cancelFlow = null, recoveryDone = null, forgotFlow = null;
    let biometricUnlock = false;
    // A parent changed the math level: the page loads its saved state again when Settings closes.
    let levelChanged = false;

    function clearSecret() {
      digits = "";
      $("parentAnswer").value = "";
    }
    /** Show one part of the parent screen under a heading. */
    function page(id, titleKey) {
      if (app.mode !== "parents") app.setMode("parents");
      for (const part of parts) $(part).hidden = part !== id;
      $("parentError").textContent = "";
      $("parentHeading").textContent = BDR.t(titleKey);
      if ($("parentHeading").focus) $("parentHeading").focus();
    }
    async function close() {
      clearSecret();
      submitPIN = cancelFlow = recoveryDone = null;
      $("parentStatus").textContent = "";
      app.setMode("setup");
      if (levelChanged) {
        // The same load as at launch, so the new level, its count and the setup and garage lines all follow.
        levelChanged = false;
        await app.setup.restore();
      }
      if ($("parentsOpen").focus) $("parentsOpen").focus();
    }

    /** A request to the native parent handler. In a desktop browser there is none. */
    async function parent(action, fields = {}) {
      const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.parent;
      if (!handler) throw Error(BDR.t("parentNeedsApp"));
      return handler.postMessage(Object.assign({ action }, fields));
    }
    /** Run a parent action once at a time; a failure shows its message. */
    function action(fn) {
      return async (...args) => {
        if (busy) return;
        busy = true;
        try {
          await fn(...args);
        } catch (error) {
          const message = (error && error.message) || BDR.t("parentFailed");
          if (app.mode === "parents") $("parentError").textContent = message;
          else app.hud.toast(message); // e.g. opening Settings in a desktop browser, which has no native shell
        } finally {
          busy = false;
        }
      };
    }

    // ---------------------------------------------------------------- PIN pad

    function pinCount() {
      $("pinCount").textContent = "●".repeat(digits.length) + "○".repeat(4 - digits.length);
      $("pinCount").setAttribute("aria-label", BDR.t("pinDigits", { n: digits.length }));
      $("pinSubmit").disabled = digits.length !== 4;
    }
    function key(value) {
      if (busy) return;
      digits = value === "Delete" ? digits.slice(0, -1) : (digits + value).slice(0, 4);
      pinCount();
    }
    for (const value of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "Delete", "0"]) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = value === "Delete" ? BDR.t("pinDelete") : value;
      button.addEventListener("click", () => key(value));
      $("pinKeys").appendChild(button);
    }
    /** Ask for four digits. forgot: offers the reset question when the PIN is forgotten. */
    function pin(titleKey, buttonKey, submit, cancel, forgot) {
      digits = "";
      submitPIN = submit;
      cancelFlow = cancel;
      $("pinSubmit").textContent = BDR.t(buttonKey);
      $("pinForgot").hidden = !forgot;
      forgotFlow = forgot ? action(forgot) : null;
      // The note explains a new PIN; it is not shown when a parent is only entering one.
      $("pinNote").hidden = buttonKey !== "pinSave";
      page("parentPin", titleKey);
      pinCount();
    }

    /** Choose (new PIN) or answer (reset) the reset question. */
    function recovery(info, reset, done, cancel) {
      recoveryDone = done;
      cancelFlow = cancel;
      $("parentAnswer").value = "";
      const select = $("parentQuestion");
      select.replaceChildren();
      info.questions.forEach((q, i) => {
        const option = doc.createElement("option");
        option.textContent = q;
        option.value = String(i);
        select.appendChild(option);
      });
      select.value = String(reset ? info.question : 0);
      select.disabled = reset;
      page("parentRecovery", reset ? "parentAnswerQuestion" : "parentChooseQuestion");
    }
    function createPIN(info, done, cancel) {
      pin("parentCreatePin", "pinSave", (value) => {
        recovery(info, false, async (question, answer) => {
          if (!(await parent("pinSet", { pin: value, question, answer }))) throw Error(BDR.t("pinNotSaved"));
          await done();
        }, cancel);
      }, cancel);
    }

    /**
     * Check the parent: Face ID / Touch ID if turned on, otherwise the PIN (made first if there is none).
     * done(created) runs once the native shell holds a grant for `purpose`; "settings" and "pinSet" go straight on
     * after a new PIN, anything else asks for the new PIN once.
     */
    async function authenticate(purpose, done, cancel, info) {
      info = info || (await parent("pinIsSet"));
      if (!info.isSet) {
        createPIN(info, async () => {
          if (purpose === "settings" || purpose === "pinSet") await done(true);
          else await authenticate(purpose, done, cancel);
        }, cancel);
        return;
      }
      if (biometricUnlock) {
        try {
          if (await parent("biometricVerify", { purpose })) { await done(false); return; }
        } catch (error) { /* A cancelled device prompt falls back to the parent PIN. */ }
      }
      const retry = () => authenticate(purpose, done, cancel);
      const forgot = () => recovery(info, true, (_question, answer) => {
        pin("parentNewPin", "pinSave", async (value) => {
          if (!(await parent("pinReset", { answer, pin: value }))) throw Error(BDR.t("pinResetRefused"));
          await retry();
        }, cancel);
      }, cancel);
      pin("parentEnterPin", "pinContinue", async (value) => {
        if (!(await parent("pinVerify", { pin: value, purpose }))) {
          const now = await parent("pinIsSet");
          throw Error(now.remaining ? BDR.t("pinWait", { s: now.remaining }) : BDR.t("pinRefused"));
        }
        await done(false);
      }, cancel, forgot);
      if (info.remaining) $("parentError").textContent = BDR.t("pinWait", { s: info.remaining });
    }

    // ---------------------------------------------------------------- settings

    // ---------------------------------------------------------------- Learning Mode and the parent notice

    function notice() {
      clearSecret();
      submitPIN = recoveryDone = null;
      page("parentNotice", "noticeTitle");
    }
    /** Save a parent setting; refused (no grant, or the store is gone) throws a message. */
    async function setSetting(key, value) {
      if ((await BDR.store.set(key, value)) !== value) throw Error(BDR.t("parentNotSaved"));
    }
    async function finish(enabled) {
      await setSetting("learningMode", enabled);
      app.learningMode = enabled;
      await setSetting("parentNoticeSeen", true);
      clearSecret();
      submitPIN = recoveryDone = null;
      page("parentConfirmation", enabled ? "confirmOn" : "confirmOff");
      $("confirmationBody").textContent = enabled ? "" : BDR.t("confirmOffBody");
      $("confirmationBody").hidden = enabled;
    }

    function switchState(id, on) {
      $(id).setAttribute("aria-checked", String(on));
      $(id).textContent = BDR.t(on ? "switchOn" : "switchOff");
    }
    function settings() {
      clearSecret();
      submitPIN = recoveryDone = null;
      page("parentSettings", "parentsTitle");
      switchState("biometricSwitch", biometricUnlock);
      switchState("learningSwitch", app.learningMode !== false);
      const pick = $("parentMathLevel");
      pick.replaceChildren();
      for (const l of BDR.data.mathLevels) {
        const option = doc.createElement("option");
        option.value = String(l.level);
        option.textContent = BDR.t("parentMathOption", { level: l.level, name: l.name });
        pick.appendChild(option);
      }
      pick.value = String(app.math.level);
    }
    async function open() {
      const saved = await BDR.store.get("biometricUnlock");
      biometricUnlock = saved === true;
      await authenticate("settings", settings, close);
    }

    $("parentsOpen").addEventListener("click", action(open));
    $("keepLearning").addEventListener("click", action(() => (app.learningMode === false
      ? authenticate("learningMode", () => finish(true), notice) : finish(true))));
    $("olderDriver").addEventListener("click", action(() => authenticate("learningMode", () => finish(false), notice)));
    $("parentStart").addEventListener("click", () => close());
    $("showNotice").addEventListener("click", () => notice());
    $("learningSwitch").addEventListener("click", action(() => authenticate("learningMode", async () => {
      const next = app.learningMode === false;
      await setSetting("learningMode", next);
      app.learningMode = next;
      settings();
    }, settings)));
    $("parentsClose").addEventListener("click", () => close());
    $("changePIN").addEventListener("click", action(() => authenticate("pinSet", async (created) => {
      if (created) { settings(); return; }
      createPIN(await parent("pinIsSet"), settings, settings);
    }, settings)));
    $("biometricSwitch").addEventListener("click", action(async () => {
      if (!biometricUnlock && !(await parent("biometricAvailable"))) throw Error(BDR.t("biometricNeedsPasscode"));
      await authenticate("biometricUnlock", async () => {
        const next = !biometricUnlock;
        if ((await BDR.store.set("biometricUnlock", next)) !== next) throw Error(BDR.t("parentNotSaved"));
        biometricUnlock = next;
        settings();
      }, settings);
    }));
    $("setMathLevel").addEventListener("click", action(async () => {
      const level = Number($("parentMathLevel").value);
      await authenticate("mathLevel", async () => {
        const record = await BDR.store.set("mathLevelSet", level);
        if (!record || record.level !== level) throw Error(BDR.t("parentNotSaved"));
        app.math = BDR.quiz.normalize(record);
        levelChanged = true;
        settings();
        $("parentStatus").textContent = BDR.t("parentMathDone", { level, q: BDR.quiz.questionsToMove() });
      }, settings);
    }));
    $("pinSubmit").addEventListener("click", action(async () => {
      if (digits.length !== 4 || !submitPIN) return;
      const value = digits;
      digits = "";
      pinCount();
      await submitPIN(value);
    }));
    $("pinForgot").addEventListener("click", () => forgotFlow && forgotFlow());
    $("recoverySave").addEventListener("click", action(async () => {
      const answer = $("parentAnswer").value;
      if (!answer.trim()) throw Error(BDR.t("parentEnterAnswer"));
      await recoveryDone(Number($("parentQuestion").value), answer);
      $("parentAnswer").value = "";
    }));
    const cancel = () => {
      if (busy) return;
      clearSecret();
      recoveryDone = null;
      if (cancelFlow) cancelFlow();
    };
    $("pinCancel").addEventListener("click", cancel);
    $("recoveryCancel").addEventListener("click", cancel);
    // A hardware keyboard types digits into the PIN pad.
    doc.addEventListener("keydown", (event) => {
      if (app.mode !== "parents" || $("parentPin").hidden || event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^[0-9]$/.test(event.key) || event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        key(event.key.length === 1 ? event.key : "Delete");
      }
    });

    return {
      /** After the saved state loads: on a first launch in the app, show the parent notice. A desktop browser has
       *  no parent area, so no notice there. */
      async start() {
        if (!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.parent)) return;
        const [seen, biometric] = await Promise.all([BDR.store.get("parentNoticeSeen"), BDR.store.get("biometricUnlock")]);
        biometricUnlock = biometric === true;
        if (seen !== true) notice();
      },
      open: action(open),
      close,
      get biometricUnlock() { return biometricUnlock; },
      /** Re-read the parent screen's own state (the switch) after a protected change. */
      settings,
      authenticate,
    };
  }

  BDR.createParents = createParents;
})();
