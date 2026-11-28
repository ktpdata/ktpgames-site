"use strict";

/**
 * Flight help (Arcade only, on by default): Brain Drain Racing's steering help, adapted for the air.
 *  - Holding the phone level flies toward the next ring, or down the approach to the runway. Tilting adds to
 *    that, and a deliberate tilt makes the help step aside, so a full tilt always gets a full response.
 *  - Near the ground, a push toward the ground fades out and the help pulls up (pulling up always works).
 *    The canyon run gets the same guard under its height limit.
 *  - Coming down onto a runway, the fuel strip or the landing channel, a dive eases to a gentle glide, and on
 *    final the help also stops a wobble ballooning the plane up. Pushing down lined up with the fuel strip
 *    mid-course counts as landing for fuel: the pull toward the ring steps aside.
 *  - Low down, the bank is limited so a wingtip cannot touch.
 *  - No turn damping, unlike Racing: Arcade's bank already eases in, and simulated pilots did better without it.
 *  - Loops, rolls and stall recovery are left alone: physics skips the help while a maneuver flies.
 */
window.CapeFlight.createFlightHelp = function (game) {
  const state = game.state;
  const {mission} = game.setup;
  const {clamp, rad} = game.graphics;
  const {heightAt, stripXZ} = game.terrain;
  const {gates} = game.missions;
  const {approachPath, finalIndex, finalHeading, wheelsDownY, targetLocalZ, landingSurface, normalizedAngle} = game.landing;

  /** Bank input per radian the plane points away from its target, and the most the help banks by itself. */
  /** The canyon run's gates weave tightly, so there the help may bank all the way. */
  const [TURN_GAIN, TURN_MAX] = mission === "slalom" ? [3, 1] : [1.6, .7];
  /** The most the help pitches by itself, as stick input. */
  const CLIMB_MAX = .45;
  /** Metres of clearance where the ground guard starts to fade a dive, and where it pulls up hardest. */
  /** The canyon run flies low over the river on purpose, so its margins are smaller. */
  const [GROUND_SOFT, GROUND_HARD] = mission === "slalom" ? [20, 6] : [45, 12];
  /** Below this height (metres) the bank is limited, down to about 5 degrees at touchdown. */
  const LOW = 25;
  /** Over a runway or the landing channel, the steepest dive the guard allows near the surface (stick input). */
  const GLIDE = .04;
  /** Landing for fuel or on final, the guard stops only a dive right into the ground. */
  const FINAL_SOFT = 15, FINAL_HARD = 4;
  /** How far out (metres beyond the strip's end) a plane heading for the fuel strip counts as landing there,
   *  and how hard the player must push down. */
  const LANDING = .1;
  const LINE_UP = 1500;
  /** Metres (plane centre above the surface) where a dive toward a runway starts to ease, and where it is
   *  down to the gentle glide; and the height at which the plane is about to touch down there. */
  const FLARE_SOFT = 20, FLARE_HARD = 4, TOUCHDOWN = 4;
  /** The ground guard looks this many steps of this many seconds ahead (4.8 s in all). */
  const LOOK = 12, LOOK_STEP = .4;
  /** The canyon run fails above 70 m: the guard keeps the plane under this. */
  const CEILING = mission === "slalom" ? 62 : Infinity;
  /** How much of the help a full tilt takes away, and the tilt below which the help stays whole. */
  const YIELD = .8, WOBBLE = .3;
  /** Stick input past which a pull or push counts as meant, and the help stops pitching against it. */
  const PITCH_INTENT = .05;
  const yieldTo = own => 1 - YIELD * clamp((Math.abs(own) - WOBBLE) / (1 - WOBBLE), 0, 1);
  /** A target this far behind and this close is inside the turn: fly on, then come round. */
  const BEHIND = 105 * rad, TOO_CLOSE = 380;

  const on = () => !!state.flightHelp && !state.simulation;

  /** Where holding level flies to now, or null when there is nothing to follow. */
  function target(pos) {
    if (state.phase === "rings") return state.nextGate >= 0 ? {point: gates[state.nextGate].center} : null;
    if (state.phase !== "approach") return null;
    const final = state.pathIndex === finalIndex, point = approachPath[state.pathIndex].point;
    if (!final) return {point};
    // On final, line up with the centreline first, as a pilot would.
    const [side, along] = stripXZ(pos.x, pos.z);
    return {final: true, heading: finalHeading - Math.atan2(side, Math.max(85, along * .3)), point, along};
  }

  function landableBelow(x, z) {
    return landingSurface(x, z) || (game.fuel.open() && game.fuel.onStrip(x, z));
  }

  /** The lowest clearance over the next few seconds of flight: [over terrain, over somewhere the plane may land
   *  (a runway, the fuel strip or the landing channel)]. */
  function clearance(pos) {
    let least = Infinity, landing = Infinity;
    const cos = Math.cos(state.pathAngle), step = state.speed * LOOK_STEP;
    // Follow the turn the plane is in (Arcade's turn rate), not a straight line along today's heading.
    const turn = 9.81 * Math.tan(state.bank) / Math.min(Math.max(10, state.speed), game.physics.cruiseSpeed) * LOOK_STEP;
    let x = pos.x, z = pos.z, heading = state.heading;
    for (let k = 0; k <= LOOK; k++) {
      if (k) {
        x += Math.sin(heading) * cos * step; z -= Math.cos(heading) * cos * step; heading += turn;
      }
      const room = pos.y + Math.sin(state.pathAngle) * step * k - Math.max(.12, heightAt(x, z));
      if (landableBelow(x, z)) {
        landing = Math.min(landing, room);
        if (room < TOUCHDOWN) break; // it touches down here, before anything further on
      } else least = Math.min(least, room);
    }
    return [least, landing];
  }

  /** Heading for the fuel strip: in front, near its centreline and pointing along it. */
  function linedUp(pos) {
    if (!game.fuel.open()) return false;
    const runway = game.fuel.strip, [cross, along] = stripXZ(pos.x, pos.z, runway);
    if (Math.abs(cross) > 80 || Math.abs(along) > runway.length / 2 + LINE_UP) return false;
    const aligned = Math.abs(Math.sin(state.heading + runway.angle)) < .5;
    // Over the strip, pointing along it is enough; short of it, it must also be ahead.
    if (Math.abs(along) <= runway.length / 2) return aligned;
    return aligned && Math.abs(normalizedAngle(Math.atan2(runway.x - pos.x, pos.z - runway.z) - state.heading)) < 35 * rad;
  }

  /** The steepest dive (stick input) allowed this high above somewhere the plane may land. */
  const easeTo = room => GLIDE + (1 - GLIDE) * clamp((room - FLARE_HARD) / (FLARE_SOFT - FLARE_HARD), 0, 1);

  /** The player's pitch and bank input, with the help added. Returns them unchanged when help is off. */
  function apply(vertical, lateral, pos, spec) {
    if (!on()) return [vertical, lateral];
    const height = () => pos.y - Math.max(.12, heightAt(pos.x, pos.z));
    const aim = target(pos);
    let pitchHelp = 0, bankHelp = 0;
    if (aim) {
      const p = aim.point;
      const dx = p.x - pos.x, dz = p.z - pos.z, distance = Math.hypot(dx, dz);
      const bearing = aim.heading ?? Math.atan2(dx, -dz);
      const error = normalizedAngle(bearing - state.heading);
      if (!(Math.abs(error) > BEHIND && distance < TOO_CLOSE && !aim.final))
        bankHelp = clamp(error * TURN_GAIN, -TURN_MAX, TURN_MAX);
      let path = Math.atan2(p.y - pos.y, Math.max(10, distance));
      if (aim.final) {
        // Aim at the touchdown point; once at or past it (a float), keep a gentle descent rather than aiming
        // back at it, and flatten just above the runway.
        const toGo = aim.along - targetLocalZ;
        path = pos.y < wheelsDownY + 3 ? -.026 : toGo < 40 ? -.05 : path;
        // Arcade drops faster at low power on final; aim off that sink.
        path += .16 * clamp((.42 - state.throttle) / .42, 0, 1);
      }
      pitchHelp = clamp(path / (.64 * spec.pitch), -CLIMB_MAX, CLIMB_MAX);
      // A deliberate tilt makes the help step aside, so a full tilt always gets a full response.
      // Small wobbles keep all of it.
      bankHelp *= yieldTo(lateral);
      if (!(aim.final && height() < GROUND_SOFT)) pitchHelp *= yieldTo(vertical);
      // Climbing or diving on purpose: the help never pitches against the player. (It held a gentle pull-up back
      // to the next ring's height, so the plane would not climb.)
      if (!aim.final && vertical * pitchHelp < 0 && Math.abs(vertical) > PITCH_INTENT) pitchHelp = 0;
    }
    const final = state.phase === "approach" && state.pathIndex === finalIndex;
    // On final the help flies the glide slope and the flare.
    if (final) {
      // Near the runway the help holds the flare: a wobble can neither dive the plane in nor balloon it up and
      // float it past the end. (Clamping only dives left a nose-up bias, and wobbly landings floated off the end.)
      const limit = easeTo(Math.min(height(), clearance(pos)[1]));
      vertical = clamp(vertical, -limit, limit);
    }
    // Ground guard: away from the final approach, never fly the player into the ground.
    if (state.phase === "rings" || (state.phase === "approach" && !final)) {
      const [room, landing] = clearance(pos);
      // Pushing down while lined up with the fuel strip mid-course, the player is landing for fuel: the pull
      // toward the ring steps aside and only a dive right into the ground is stopped, as on final.
      const fuelLanding = state.phase === "rings" && vertical < -LANDING && linedUp(pos);
      const [soft, hard, lift] = fuelLanding ? [FINAL_SOFT, FINAL_HARD, .5] : [GROUND_SOFT, GROUND_HARD, .8];
      if (fuelLanding) pitchHelp = bankHelp = 0;
      // Coming down where the plane may land, a dive eases to a gentle glide so it lands softly.
      vertical = Math.max(vertical, -easeTo(landing));
      if (vertical < 0) vertical *= clamp((room - hard) / (soft - hard), 0, 1);
      if (room < soft) pitchHelp = Math.max(pitchHelp, (soft - room) / (soft - hard) * lift);
      if (pos.y > CEILING - 15 && vertical > 0) vertical *= clamp((CEILING - pos.y) / 15, 0, 1);
      if (pos.y > CEILING) pitchHelp = Math.min(pitchHelp, -.3);
    }
    // Low over the ground or water, keep the wings near level so a wingtip cannot touch.
    const wings = clamp(.08 + .92 * (height() - 2) / LOW, .08, 1);
    return [clamp(vertical + pitchHelp, -1, 1), clamp(lateral + bankHelp, -wings, wings)];
  }

  // Distinct names: the mission tests spread every system's exports into one scope.
  return {helpInput: apply, helpOn: on, helpTarget: target, groundClearance: clearance, fuelLineUp: linedUp};
};
