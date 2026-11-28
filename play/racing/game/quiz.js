// Math questions with three answer choices, generated from a level description (data/math-levels.js) and a
// seeded random source, plus the adaptive level that decides which level a player sees.
// Choices are shown in ascending order; the right answer is equally likely to be the lowest, middle or highest,
// so its button position cannot be predicted.
(function () {
  "use strict";
  const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const MINUS = "−";

  /** A number as shown on screen: a true minus sign for negatives. */
  const show = (n) => (n < 0 ? MINUS + Math.abs(n) : String(n));
  /** A number as read aloud. */
  const say = (n) => (n < 0 ? BDR.t("sayNegative", { n: Math.abs(n) }) : String(n));

  const FRACTIONS = [
    { d: 2, glyph: "½", word: "fraction.half" },
    { d: 4, glyph: "¼", word: "fraction.quarter" },
    { d: 3, glyph: "⅓", word: "fraction.third" },
  ];
  const PERCENTS = [10, 25, 50];

  /** Question makers by kind: each returns { prompt, speech, answer }. */
  const KINDS = {
    add(rng, l) {
      const a = int(rng, 0, l.max), b = int(rng, 0, l.max - a);
      return { prompt: a + " + " + b + " = ?", speech: BDR.t("sayPlus", { a, b }), answer: a + b, trivial: !a || !b };
    },
    sub(rng, l) {
      const a = int(rng, 1, l.max), b = int(rng, 0, a);
      return { prompt: a + " " + MINUS + " " + b + " = ?", speech: BDR.t("sayMinus", { a, b }), answer: a - b, trivial: !b || b === a };
    },
    addSub(rng, l) {
      return rng() < 0.5 ? KINDS.add(rng, l) : KINDS.sub(rng, l);
    },
    times(rng, l) {
      const a = int(rng, 1, l.max), b = int(rng, 1, l.max);
      return { prompt: a + " × " + b + " = ?", speech: BDR.t("sayTimes", { a, b }), answer: a * b };
    },
    divide(rng, l) {
      const b = int(rng, 1, l.by || l.max), q = int(rng, 1, l.max), a = b * q;
      return { prompt: a + " ÷ " + b + " = ?", speech: BDR.t("sayDivide", { a, b }), answer: q };
    },
    twoByOne(rng, l) {
      const a = int(rng, 10, 99), b = int(rng, 2, l.by || 9);
      return { prompt: a + " × " + b + " = ?", speech: BDR.t("sayTimes", { a, b }), answer: a * b };
    },
    order(rng, l) {
      const a = int(rng, 1, l.max), b = int(rng, 2, l.max), c = int(rng, 2, l.max);
      const form = int(rng, 0, 2);
      if (form === 0) return { prompt: a + " + " + b + " × " + c + " = ?", speech: BDR.t("sayPlusTimes", { a, b, c }), answer: a + b * c };
      if (form === 1) return { prompt: b + " × " + c + " + " + a + " = ?", speech: BDR.t("sayTimesPlus", { a: b, b: c, c: a }), answer: b * c + a };
      const small = Math.min(a, b * c);
      return { prompt: b + " × " + c + " " + MINUS + " " + small + " = ?", speech: BDR.t("sayTimesMinus", { a: b, b: c, c: small }), answer: b * c - small };
    },
    fraction(rng, l) {
      const f = FRACTIONS[int(rng, 0, FRACTIONS.length - 1)], k = int(rng, 1, l.max), n = f.d * k;
      return { prompt: f.glyph + " of " + n + " = ?", speech: BDR.t("sayOf", { part: BDR.t(f.word), n }), answer: k };
    },
    percent(rng, l) {
      const p = PERCENTS[int(rng, 0, PERCENTS.length - 1)], step = 100 / gcd(p, 100), n = step * int(rng, 1, Math.floor(l.max / step));
      return { prompt: p + "% of " + n + " = ?", speech: BDR.t("sayPercent", { p, n }), answer: (p * n) / 100 };
    },
    negative(rng, l) {
      const form = int(rng, 0, 3), a = int(rng, 1, l.max), b = int(rng, 1, l.max);
      if (form === 0) { // a negative start plus a positive number
        return { prompt: show(-a) + " + " + b + " = ?", speech: BDR.t("sayPlus", { a: say(-a), b }), answer: b - a };
      }
      if (form === 1) { // subtract past zero
        return { prompt: a + " " + MINUS + " " + (a + b) + " = ?", speech: BDR.t("sayMinus", { a, b: a + b }), answer: -b };
      }
      if (form === 2) { // x + a = c, with c possibly negative
        const x = int(rng, -l.max, l.max), c = x + a;
        return { prompt: "x + " + a + " = " + show(c) + "   x = ?", speech: BDR.t("sayEquationPlus", { a, c: say(c) }), answer: x };
      }
      const x = int(rng, -l.max, l.max), m = int(rng, 2, 9); // m × x = c
      return { prompt: m + "x = " + show(m * x) + "   x = ?", speech: BDR.t("sayEquationTimes", { a: m, c: say(m * x) }), answer: x };
    },
  };

  function gcd(a, b) {
    return b ? gcd(b, a % b) : a;
  }

  function levelData(level) {
    const all = BDR.data.mathLevels;
    return all.find((l) => l.level === level) || all[0];
  }

  /** Three distinct choices around the answer in ascending order; null when a choice would be below zero. */
  function choices(answer, rank, spread, rng, negative) {
    const d1 = int(rng, 1, spread), d2 = int(rng, 1, spread);
    const list = rank === 0 ? [answer, answer + d1, answer + d1 + d2]
      : rank === 1 ? [answer - d1, answer, answer + d2]
        : [answer - d1 - d2, answer - d1, answer];
    if (!negative && list[0] < 0) return null;
    return list;
  }

  /**
  /** Prompts asked lately, newest last: a question is never asked again while it is in here. */
  const asked = [];
  const NO_REPEAT = 40;
  const TRIES = 400; // a level too small to have a fresh question gives the least recently asked instead
  const REVIEW_TRIES = 1000; // a review level with no fresh answer left gives way to the player's own level

  /**
   * A question for a level: { level, prompt, speech, answer, choices: [3 ascending numbers], labels: [3 strings] }.
   * The right answer's rank is drawn first, so lowest, middle and highest are equally likely.
   * `used`, from newSet, applies the set rules for a garage drill or a pit stop (as in Brain Drain Flying), and
   * there about 15% of questions are review from a random lower level; `level` on the question says which.
   * Without it a question is drawn on its own, as before.
   */
  function question(level, rng, used) {
    const own = levelData(level);
    let l = used && level > 1 && rng() < BDR.data.mathProgress.review ? levelData(int(rng, 1, level - 1)) : own;
    let rank = int(rng, 0, 2);
    let fallback = null;
    for (let tries = 0; ; tries++) {
      // A small review level can run out within a set (easy addition has only nine non-trivial answers, and a
      // drill at a higher level may already have used them): then the question comes from the player's own level.
      if (l !== own && tries >= REVIEW_TRIES) { l = own; tries = 0; fallback = null; }
      const q = KINDS[l.kind](rng, l);
      // Within a set: every answer different, so never the same question twice, and no trivial sums like 3 − 3 or
      // 7 + 0. A rule is dropped only if the level runs out (easy addition has nine non-trivial answers, so a tenth
      // question may be 1 + 0).
      if (used && (used.answers.has(q.answer) && tries < 3500 || q.trivial && tries < 2000)) continue;
      // In a set, a small answer may still fit higher up with the closest choices (2 as the highest of 0, 1, 2),
      // and the position is drawn again for each try, so the free answer that is left can always be placed.
      if (used && tries) rank = int(rng, 0, 2);
      const list = choices(q.answer, rank, l.spread, rng, !!l.negative) || (used && choices(q.answer, rank, 1, rng, !!l.negative));
      if (!list) continue;
      delete q.trivial;
      const out = Object.assign(q, { level: l.level, choices: list, labels: list.map(show), spoken: list.map(say) });
      const seen = asked.indexOf(q.prompt);
      if (seen >= 0 && tries < TRIES) {
        if (!fallback || seen < fallback.seen) fallback = { q: out, seen };
        continue;
      }
      const pick = seen >= 0 && fallback ? fallback.q : out;
      const i = asked.indexOf(pick.prompt);
      if (i >= 0) asked.splice(i, 1);
      asked.push(pick.prompt);
      if (asked.length > NO_REPEAT) asked.shift();
      if (used) used.answers.add(pick.answer);
      return pick;
    }
  }

  /** A fresh record for one set of questions (a garage drill or a pit stop), for question(level, rng, used). */
  const newSet = () => ({ answers: new Set() });

  // ---------------------------------------------------------------- adaptive level

  /** Questions a level needs before moving up: `up.days` game days of `up.of` questions each (7 × 40 = 280). */
  const questionsToMove = () => BDR.data.mathProgress.up.days * BDR.data.mathProgress.up.of;

  /** A saved progress record made safe: { level, recent: up to 40 booleans, newest last, answered: questions
   *  answered at this level, review included (counted up to questionsToMove) }. A record with days instead of answered
   *  is from the calendar-day rule: each day it counted becomes one game day of questions. A record with neither is
   *  from the old ten-level ladder: its level moves to where those questions start now, with a fresh count. */
  function normalize(saved) {
    const rules = BDR.data.mathProgress, top = BDR.data.mathLevels.length, cap = questionsToMove();
    const legacy = !saved || !("answered" in saved || "days" in saved);
    let level = saved && Number.isInteger(saved.level) ? saved.level : 1;
    if (legacy) level = BDR.data.mathLegacyLevels[Math.min(Math.max(level, 1), 10) - 1];
    level = Math.min(Math.max(level, 1), top);
    if (legacy) return { level, recent: [], answered: 0 };
    const recent = Array.isArray(saved.recent) ? saved.recent.filter((x) => typeof x === "boolean").slice(-rules.up.of) : [];
    const count = "answered" in saved ? saved.answered : Number.isInteger(saved.days) ? saved.days * rules.up.of : 0;
    const answered = Number.isInteger(count) ? Math.min(Math.max(count, 0), cap) : 0;
    return { level, recent, answered };
  }

  /** Record one answer. Returns the new progress; `moved` is +1, -1 or 0. Never skips a level. Moving up needs a
   *  week of game days at the level (280 questions) and 32 of the last 40 right. Dropping back lands on a level
   *  already played for its week, so climbing back needs only the right answers. */
  function record(progress, right) {
    const rules = BDR.data.mathProgress, top = BDR.data.mathLevels.length, cap = questionsToMove();
    const recent = progress.recent.concat([right]).slice(-rules.up.of);
    const answered = Math.min(cap, (progress.answered || 0) + 1);
    const lastUp = recent.slice(-rules.up.of), lastDown = recent.slice(-rules.down.of);
    if (answered >= cap && lastUp.length >= rules.up.of && lastUp.filter(Boolean).length >= rules.up.right && progress.level < top) {
      return { level: progress.level + 1, recent: [], answered: 0, moved: 1 };
    }
    if (lastDown.filter((x) => !x).length >= rules.down.wrong && progress.level > 1) {
      return { level: progress.level - 1, recent: [], answered: cap, moved: -1 };
    }
    return { level: progress.level, recent, answered, moved: 0 };
  }

  BDR.quiz = { question, newSet, levelData, KINDS, show, normalize, record, questionsToMove };
})();
