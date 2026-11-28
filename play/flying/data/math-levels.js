// Math levels for the fuel stops and hangar drills, easiest first. Questions are generated in code (game/quiz.js)
// from these descriptions, never hand-written. max: the biggest number (it grows by 5 from level to level where it
// can). by: the biggest divisor or one-digit factor, where that differs. spread: the furthest a wrong answer sits
// from the right one. negative: whether answers (right or wrong) may be below zero.
// Every level has at least ten different answers, so a drill never repeats one.
(function () {
  "use strict";
  BDR.data = BDR.data || {};
  BDR.data.mathLevels = [
    { level: 1, name: "Addition within 10", kind: "add", max: 10, spread: 3 },
    { level: 2, name: "Addition within 15", kind: "add", max: 15, spread: 3 },
    { level: 3, name: "Addition within 20", kind: "add", max: 20, spread: 3 },
    { level: 4, name: "Subtraction within 10", kind: "sub", max: 10, spread: 3 },
    { level: 5, name: "Subtraction within 15", kind: "sub", max: 15, spread: 3 },
    { level: 6, name: "Subtraction within 20", kind: "sub", max: 20, spread: 3 },
    { level: 7, name: "Addition and subtraction within 25", kind: "addSub", max: 25, spread: 4 },
    { level: 8, name: "Addition and subtraction within 30", kind: "addSub", max: 30, spread: 4 },
    { level: 9, name: "Addition and subtraction within 35", kind: "addSub", max: 35, spread: 5 },
    { level: 10, name: "Addition and subtraction within 40", kind: "addSub", max: 40, spread: 5 },
    { level: 11, name: "Addition and subtraction within 45", kind: "addSub", max: 45, spread: 6 },
    { level: 12, name: "Addition and subtraction within 50", kind: "addSub", max: 50, spread: 6 },
    { level: 13, name: "Times tables to 5 × 5", kind: "times", max: 5, spread: 4 },
    { level: 14, name: "Times tables to 10 × 10", kind: "times", max: 10, spread: 6 },
    { level: 15, name: "Dividing by 1 to 5", kind: "divide", max: 10, by: 5, spread: 3 },
    { level: 16, name: "Dividing by 1 to 10", kind: "divide", max: 10, by: 10, spread: 3 },
    { level: 17, name: "Two-digit × 2 to 5", kind: "twoByOne", by: 5, spread: 15 },
    { level: 18, name: "Two-digit × 2 to 9", kind: "twoByOne", by: 9, spread: 20 },
    { level: 19, name: "Order of operations, numbers to 5", kind: "order", max: 5, spread: 4 },
    { level: 20, name: "Order of operations, numbers to 10", kind: "order", max: 10, spread: 6 },
    { level: 21, name: "Fractions of a number, answers to 10", kind: "fraction", max: 10, spread: 3 },
    { level: 22, name: "Fractions of a number, answers to 15", kind: "fraction", max: 15, spread: 3 },
    { level: 23, name: "Percentages of numbers to 100", kind: "percent", max: 100, spread: 5 },
    { level: 24, name: "Percentages of numbers to 200", kind: "percent", max: 200, spread: 10 },
    { level: 25, name: "Negative numbers and equations to 5", kind: "negative", max: 5, spread: 3, negative: true },
    { level: 26, name: "Negative numbers and equations to 10", kind: "negative", max: 10, spread: 4, negative: true },
  ];
  // Adaptive progress, per player: a game day is `up.of` (40) questions and a level lasts `up.days` (7) game days,
  // so 280 questions, review included. Move up once that many are answered at the level and `up.right` of the last
  // `up.of` are right (80%, as in Brain Drain Math). Down after `down.wrong` wrong of the last `down.of`.
  // One level at a time.
  // review: the share of a drill's or fuel stop's questions drawn from a lower level, for practice.
  BDR.data.mathProgress = { up: { right: 32, of: 40, days: 7 }, down: { wrong: 3, of: 5 }, review: 0.15 };
  // Saves from the first ten-level ladder: where each old level's questions start on this one.
  BDR.data.mathLegacyLevels = [1, 4, 7, 13, 15, 17, 19, 21, 23, 25];
})();
