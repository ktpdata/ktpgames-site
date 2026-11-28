// Hangar: credits and plane upgrades, Brain Drain Racing's garage (data/upgrades.js there) with Flying's four parts.
// Each plane has four parts with three steps each; every step costs more than the one before and needs a minimum
// math level, so upgrades follow learning. Effects are fractions added per step to the plane's spec.
(function () {
  "use strict";
  BDR.data = BDR.data || {};
  // The planes in setup order, as the garage rules expect a list with ids (Racing's BDR.data.cars).
  BDR.data.planes = [{ id: "trainer" }, { id: "scout" }, { id: "biplane" }, { id: "twin" }];
  BDR.data.upgrades = {
    parts: [
      { id: "engine", effects: { power: 0.06, climb: 0.05 } },     // power and climb
      { id: "propeller", effects: { speed: 0.03 } },               // top speed
      { id: "controls", effects: { roll: 0.06, pitch: 0.06 } },    // control surfaces: roll and pitch response
      { id: "gear", effects: { sink: 0.12, drift: 0.12 } },        // landing gear: sink-rate and side-drift limits
    ],
    steps: 3,
    costs: [20, 45, 80],     // credits for step 1, 2 and 3 (Racing's costs)
    mathLevel: [1, 7, 17],   // minimum math level for step 1, 2 and 3 (Racing's 1, 3 and 6, on Flying's longer ladder)
    // Upgrades apply in every mission except the time trial and the daily challenge, which stay stock so times
    // and scores compare (and only stock times go to Game Center).
    modes: ["school", "classic", "fog", "delivery", "slalom"],
  };
  // Credits: Racing's race table (12, 9, 7, 5, 4, 3) by mission result, best first, and per right drill answer.
  BDR.data.credits = {
    race: [12, 9, 7, 5, 4, 3],
    results: ["gold", "silver", "bronze", "finished", "penalty", "attempted"],
    medals: { gold: 90, silver: 75, bronze: 60 }, // landing score (0–100) for each medal
    drillQuestions: 10, perRightAnswer: 1, max: 99999,
  };
})();
