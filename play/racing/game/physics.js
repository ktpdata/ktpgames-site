// Driving physics on a 1/120 s step. Arcade model here; the simulator model plugs in through BDR.physics.models.
(function () {
  "use strict";
  const { clamp, approach, wrapAngle } = BDR.math;
  const G = 9.81;
  const REVERSE_SPEED = 6;
  /** Arcade handbrake drift: yaw boost, how far past grip the nose may swing, speed lost per second,
   *  and how quickly travel follows the nose while drifting and after letting go. */
  // Drift: the nose swings as fast as at `steadySpeed` whatever the speed (so a drift at 120 mph still swings
  // out), while the direction of travel follows it no harder than `pathGrip` times the tyres' grip.
  const DRIFT = { minSpeed: 6, yaw: 1.7, capScale: 2.2, scrub: 3, slipScrub: 4, follow: 1.4, recover: 5, steadySpeed: 22, pathGrip: 2.4 };

  function createCar(spec, track, s, offset) {
    const p = track.sampleAt(s);
    const car = {
      spec, x: p.x + p.rx * (offset || 0), z: p.z + p.rz * (offset || 0), y: p.y,
      heading: p.heading, speed: 0, vx: 0, vz: 0, yawRate: 0, steer: 0, slip: 0,
      lateralG: 0, longG: 0, roll: 0, pitch: 0,
      hint: p.index, s: p.s, offset: offset || 0, surface: "road", onRoad: true, wheelsOff: 0,
    };
    return car;
  }

  /** Place a car on the track at a distance and offset, standing still or rolling. */
  function place(car, track, s, offset, speed) {
    const p = track.sampleAt(s);
    car.x = p.x + p.rx * offset;
    car.z = p.z + p.rz * offset;
    car.heading = p.heading;
    car.speed = speed || 0;
    car.vx = Math.sin(car.heading) * car.speed;
    car.vz = -Math.cos(car.heading) * car.speed;
    car.yawRate = 0;
    car.steer = 0;
    car.slip = 0;
    car.minArmed = false;
    car.travel = car.heading;
    car.hint = p.index;
    sense(car, track);
  }

  /** Where the car is on the track and what is under its wheels. */
  function sense(car, track) {
    const at = track.locate(car.x, car.z, car.hint);
    car.hint = at.index;
    car.s = at.s;
    car.offset = at.offset;
    const p = track.sampleAt(at.s);
    car.trackSample = p;
    const half = p.w / 2;
    const reach = car.spec.size.width / 2;
    // Count wheels past the road edge (two per side).
    const outer = Math.abs(at.offset) + reach, inner = Math.abs(at.offset) - reach;
    car.wheelsOff = outer <= half ? 0 : inner > half ? 4 : 2;
    car.onRoad = car.wheelsOff < 4;
    car.surface = car.wheelsOff === 0 ? "road" : BDR.surfaces.at(track, at.s, at.offset);
    const clampedOffset = clamp(at.offset, -half, half);
    const roadY = p.y + Math.sin(p.bank) * clampedOffset;
    // Off the road the wheels sit on what is drawn there: the terrain, or a gravel trap laid at road level.
    const offRoad = track.groundAt && Math.abs(at.offset) > half;
    let ground = offRoad ? track.groundAt(car.x, car.z) : roadY;
    if (offRoad && car.surface === "gravel" && Math.abs(at.offset) <= half + BDR.surfaces.RUNOFF) {
      ground = Math.max(ground, p.y + Math.sin(p.bank) * at.offset);
    }
    car.y = offRoad ? Math.max(ground, roadY - 8) : roadY;
    // Open water: the car stays at the surface and wades to a stop; it never sinks out of sight.
    if (offRoad && track.seaLevel !== undefined && ground < track.seaLevel + 0.2) {
      car.y = track.seaLevel - 0.15;
      car.surface = "water";
      car.wheelsOff = 4;
      car.onRoad = false;
    }
    car.bank = p.bank;
  }

  /** Grip and drag multipliers for the current surface. Half the wheels off blends the two. */
  /** Aero upgrades: extra grip that grows with the square of speed, full at top speed. Stock cars have none. */
  function aeroGrip(spec, v) {
    return 1 + (spec.aero || 0) * Math.min(1, (v / spec.topSpeed) ** 2);
  }

  function surfaceFactors(car) {
    const spec = car.spec;
    if (car.wheelsOff === 0) return { grip: 1, drag: 0 };
    const kind = car.surface;
    if (kind === "water") return { grip: 0.35, drag: 9 };
    const g = kind === "road" ? 1 : spec.surfaces[kind] !== undefined ? spec.surfaces[kind] : 0.6;
    const d = kind === "road" ? 0 : spec.drag[kind] !== undefined ? spec.drag[kind] : 2;
    const share = car.wheelsOff / 4;
    return { grip: 1 + (g - 1) * share, drag: d * share };
  }

  /**
   * What the pedals ask for, in m/s² along the car: engine force fades towards top speed; braking and
   * reverse share the brake pedal. Returns { accel, resist, braking }.
   */
  function pedals(car, input, f, v) {
    const spec = car.spec;
    let accel = 0, braking = false;
    if (input.brake > 0) {
      if (v > 0.4) {
        accel = -spec.brake * input.brake * (0.55 + 0.45 * f.grip);
        braking = true;
      } else accel = v > -REVERSE_SPEED ? -spec.accel * 0.6 : 0; // standstill: brake becomes reverse
    } else if (v < -0.1) {
      accel = spec.brake * 0.6; // releasing the brake while reversing brings the car to rest
      braking = true;
    } else {
      const power = Math.max(0, 1 - (v / spec.topSpeed) ** 2);
      accel = spec.accel * input.throttle * power * (0.7 + 0.3 * f.grip);
      if (input.throttle === 0) accel = -0.8; // engine braking
    }
    // The power curve already holds the car below top speed; air drag only slows a coasting car.
    const air = input.throttle > 0 && input.brake === 0 ? 0 : 0.0004 * v * v;
    const resist = (f.drag + 0.12 + air) * Math.sign(v);
    return { accel, resist, braking };
  }

  /** Apply a longitudinal change without braking through zero into reverse. */
  function settle(v, next, input, accel) {
    if (input.brake > 0 && v > 0 && next < 0) return 0;
    if (input.brake === 0 && v < 0 && next > 0) return 0;
    if (Math.abs(next) < 0.02 && accel === 0) return 0;
    return next;
  }

  function longitudinal(car, input, f, dt) {
    const v = car.speed;
    const { accel, resist } = pedals(car, input, f, v);
    const next = settle(v, v + (accel - resist) * dt, input, accel);
    car.longG = (next - v) / dt / G;
    car.speed = next;
  }

  /** Available front-wheel angle shrinks with speed so the car stays controllable at top speed. */
  function steerAngle(spec, speed, input) {
    const lock = spec.steerLock / (1 + Math.abs(speed) / spec.steerFade);
    return input * lock;
  }

  /** Full player input at speed asks for this much more than the tyres can give, so the limit is still reachable. */
  const LIMIT_REACH = 1.15;

  /**
   * The player's steering, scaled so that at speed full input asks for just past the tyres' grip. Without this,
   * a small tilt already asks for more cornering than the grip allows, and the car turns as hard as at full
   * lock, so steering feels all-or-nothing. Computer drivers steer by feedback and do not use it.
   */
  function playerSteer(spec, speed, steer) {
    const v = Math.abs(speed);
    if (v <= 1) return steer;
    const lock = spec.steerLock / (1 + v / spec.steerFade);
    const limit = Math.atan((spec.wheelbase * spec.grip * aeroGrip(spec, v) * G * LIMIT_REACH) / (v * v));
    return steer * Math.min(1, limit / lock);
  }

  /** Traction control for the player in the simulator: throttle eases off as the rear slides past this... */
  const TC_START = 0.08;  // ...slip angle (radians), reaching zero this much further on.
  const TC_RANGE = 0.1;

  /** Once the player has gone faster than this (25 mph), the car never drops below it unless they brake. */
  const MIN_SPEED = 11.18;
  /** Steering help: how far ahead (seconds of travel) it reads the road's curve; how firmly it points the car
   * back along the road (steer per radian off the road's direction); and how hard it keeps the car off the road
   * edge (steer per metre past EDGE_KEEP metres from the edge). */
  const HELP_LOOK = 0.25;
  const HEAD_GAIN = 2.5;
  const HEAD_GAIN_MID = 0.3;  // the pull mid-road, where the player steers freely
  const EDGE_ZONE = 4;        // metres before EDGE_KEEP over which the pull firms up
  const YAW_DAMP = 0.2;   // steer per rad/s of turning away from the road's own turn
  const EDGE_KEEP = 1.5;
  const EDGE_PUSH = 0.6;
  /** Corner speed help: share of the car's grip it plans corners for. */
  const HELP_GRIP = 0.75;
  const HELP_RECOVER = 14; // m/s: the most the helped car does off the road or at full steering
  /** Arcade turning: steering hard slows the car, so it can always make the turn the player asks for. Full
   * tilt slows it to the speed it can corner at this radius (metres); half tilt to the speed for twice that. */
  const TURN_RADIUS = 30;
  const TURN_FROM = 0.25;  // tilt below this never slows the car
  /** Arcade without steering help still eases off for a corner ahead the car cannot make, planned along the road's
   * centre at this share of the tyres' grip. The centre is tighter than a racing line, so above 1 still keeps a
   * full-gas kid on the road while a good driver loses only a second or two a lap. */
  const CORNER_GRIP = 1.1;

  /**
   * Steering help: the steering a car needs to follow the road's curve at its current speed (as a fraction of
   * its lock), a pull back to the road's direction, and a push back from the road edge. Added to the player's
   * own steering, so holding the phone level follows the road and tilting moves the car across it.
   */
  function roadSteer(car, track) {
    const spec = car.spec, v = Math.abs(car.speed);
    if (!track || v < 1 || car.speed < 0) return 0;
    const ahead = track.sampleAt(car.s + v * HELP_LOOK);
    const lock = spec.steerLock / (1 + v / spec.steerFade);
    let steer = Math.atan(spec.wheelbase * ahead.curve) / lock;
    const here = track.sampleAt(car.s);
    // Mid-road the player steers freely; heading towards an edge, the pull back along the road firms up.
    const toward = Math.sign(wrapAngle(car.heading - here.heading)) === Math.sign(car.offset || 0);
    const edgeRoom = here.w / 2 - Math.abs(car.offset || 0);
    const firm = toward ? clamp(1 - (edgeRoom - EDGE_KEEP) / EDGE_ZONE, 0, 1) : 0;
    steer -= wrapAngle(car.heading - here.heading) * (HEAD_GAIN_MID + (HEAD_GAIN - HEAD_GAIN_MID) * firm);
    // Damping: resist turning faster or slower than the road does, so the car settles instead of weaving.
    steer -= ((car.yawRate || 0) - v * here.curve) * YAW_DAMP;
    const past = EDGE_KEEP - edgeRoom;
    if (past > 0) steer -= Math.sign(car.offset) * past * EDGE_PUSH;
    return steer;
  }

  /** The fastest the helped car should be going at each point of the road, braking ahead of corners. */
  function helpSpeeds(track, spec, grip = HELP_GRIP) {
    const key = [spec.id, spec.grip, spec.aero || 0, spec.brake, grip].join("@"); // upgraded specs plan their own
    track.helpSpeeds = track.helpSpeeds || {};
    if (!track.helpSpeeds[key]) {
      const line = { curve: track.samples.map((p) => p.curve) };
      track.helpSpeeds[key] = BDR.ai.speedPlan(track, line, spec, grip);
    }
    return track.helpSpeeds[key];
  }

  /**
   * Driver aids for the player's controls (computer drivers do not use them).
   *  - Arcade: proportional steering at speed (playerSteer).
   *  - Simulator: steering left raw (its tyres need extra angle to bite); traction control stops the gas
   *    spinning the car round (it only trims throttle; braking slides still work).
   *  - Steering help (`aids.track` given; Arcade only): the road is steered for the player (roadSteer), and the car slows
   *    for corners it is too fast for (helpSpeeds).
   *  - Arcade turning (steering help off): steering hard slows the car to a speed it can turn at, and with
   *    `aids.road` given it eases off for a corner ahead it could not make. It never steers.
   *  - Minimum speed (`aids.minSpeed`): once the player has passed 25 mph, below it the car accelerates on its
   *    own unless braking. Starting off (and after a reset) the player drives it up to speed themselves.
   */
  function playerControls(car, controls, model, aids) {
    const out = Object.assign({}, controls);
    if (model === "sim") {
      const slip = Math.abs(car.slip || 0);
      const keep = Math.max(0, Math.min(1, 1 - (slip - TC_START) / TC_RANGE));
      out.throttle = controls.throttle * keep;
    } else if (!(controls.handbrake > 0)) out.steer = playerSteer(car.spec, car.speed, controls.steer); // drifting takes full steering
    // Arcade without steering help: turning hard eases off the gas and brakes down to a speed the turn can be made at.
    // The limits loosen as the driver level rises (game/driverlevel.js: aids.freedom 0..1) and are off at 1.
    const tilt = Math.abs(controls.steer || 0), free = Math.min(1, Math.max(0, (aids && aids.freedom) || 0));
    if (model !== "sim" && !(aids && aids.track) && !(controls.handbrake > 0) && car.speed > 0 && free < 1) {
      const reach = car.spec.grip * surfaceFactors(car).grip * aeroGrip(car.spec, car.speed) * G * LIMIT_REACH;
      let limit = tilt > TURN_FROM ? Math.sqrt((reach * TURN_RADIUS) / tilt) : Infinity;
      if (aids && aids.road) {
        const plan = helpSpeeds(aids.road, car.spec, CORNER_GRIP);
        limit = Math.min(limit, plan[Math.min(plan.length - 1, Math.max(0, Math.floor(car.s / aids.road.step)))]);
      }
      const over = car.speed - limit / Math.sqrt(1 - free);
      if (over > 0) {
        out.throttle = 0;
        out.brake = Math.max(out.brake || 0, clamp(over / 1.5, 0, 1));
      }
    }
    if (car.speed > MIN_SPEED) car.minArmed = true;
    if (aids && aids.minSpeed && car.minArmed && !(controls.brake > 0) && !(controls.handbrake > 0) && car.speed < MIN_SPEED) out.throttle = 1;
    // Holding Drift, steering help steps aside: it would steer against the slide and brake out of it.
    if (aids && aids.track && !(controls.handbrake > 0)) {
      let own = out.steer;
      // Near an edge, the player's steering towards that edge fades out: they can always steer away from it.
      const here = car.trackSample;
      if (here && Math.sign(own) === Math.sign(car.offset || 0)) {
        const room = here.w / 2 - Math.abs(car.offset || 0);
        own *= clamp((room - EDGE_KEEP) / EDGE_ZONE, 0, 1);
      }
      out.steer = clamp(own + roadSteer(car, aids.track), -1, 1);
      // Corner speed help: ease off and brake for a corner the car is too fast for.
      const plan = helpSpeeds(aids.track, car.spec);
      const i = Math.min(plan.length - 1, Math.max(0, Math.floor(car.s / aids.track.step)));
      // Off the road, or with the helped steering at its limit, slow right down so the car can get back.
      const room = car.trackSample ? car.trackSample.w / 2 - Math.abs(car.offset || 0) : 1;
      const limit = room < 0 || Math.abs(out.steer) > 0.95 ? Math.min(plan[i], HELP_RECOVER) : plan[i];
      const over = car.speed - limit;
      if (over > 0) {
        out.throttle = 0;
        out.brake = Math.max(out.brake || 0, clamp(over / 3, 0, 1));
      }
    }
    return out;
  }

  const arcade = {
    step(car, input, track, dt, opts) {
      const spec = car.spec;
      const f = surfaceFactors(car);
      car.steer = approach(car.steer, input.steer, spec.steerRate * dt);
      const before = car.speed;
      longitudinal(car, input, f, dt);
      const v = car.speed;
      const angle = steerAngle(spec, v, car.steer);
      let yawRate = (v * Math.tan(angle)) / spec.wheelbase;
      // Cornering force capped by grip: past the cap the car simply runs wide.
      const margin = opts && opts.gripMargin ? opts.gripMargin : 1;
      const maxLat = spec.grip * aeroGrip(spec, v) * G * f.grip * margin;
      // Handbrake drift: the nose swings round faster than the grip cap allows, while the direction of
      // travel lags behind it. Let go and travel catches up with the nose again.
      const drifting = input.handbrake > 0 && v > DRIFT.minSpeed;
      if (drifting) {
        const swing = Math.min(Math.abs(v), DRIFT.steadySpeed);
        yawRate = ((swing * Math.tan(steerAngle(spec, swing, car.steer))) / spec.wheelbase) * DRIFT.yaw;
        const cap = (maxLat * DRIFT.capScale) / Math.max(swing, 1);
        yawRate = clamp(yawRate, -cap, cap);
        // Locked rear wheels: no drive, and the slide scrubs speed, more the further the car is sideways.
        const sideways = Math.abs(wrapAngle(car.heading - (car.travel === undefined ? car.heading : car.travel)));
        car.speed = Math.max(0, before - (DRIFT.scrub + DRIFT.slipScrub * sideways) * dt);
      } else if (Math.abs(yawRate * v) > maxLat && Math.abs(v) > 0.1) yawRate = (Math.sign(yawRate) * maxLat) / Math.abs(v);
      car.yawRate = yawRate;
      car.heading = wrapAngle(car.heading + yawRate * dt);
      if (car.travel === undefined) car.travel = car.heading;
      // Out of a drift, travel turns with the nose and any leftover slide dies away.
      if (!drifting) car.travel = wrapAngle(car.travel + yawRate * dt);
      const lag = wrapAngle(car.heading - car.travel);
      // Drifting, travel follows the nose no harder than the tyres allow, so at speed the car slides wider.
      const follow = drifting ? Math.min(DRIFT.follow, (maxLat * DRIFT.pathGrip) / Math.max(Math.abs(v) * Math.abs(lag), 1e-3)) : DRIFT.recover;
      car.travel = wrapAngle(car.travel + lag * (1 - Math.exp(-follow * dt)));
      if (!drifting && Math.abs(wrapAngle(car.heading - car.travel)) < 0.002) car.travel = car.heading;
      const speed = car.speed;
      car.vx = Math.sin(car.travel) * speed;
      car.vz = -Math.cos(car.travel) * speed;
      car.lateralG = (yawRate * speed) / G;
      car.slip = wrapAngle(car.travel - car.heading);
    },
  };

  const models = { arcade };

  /** Advance one car by one fixed step. */
  function step(car, input, track, dt, opts) {
    const model = models[(opts && opts.model) || "arcade"] || arcade;
    model.step(car, input, track, dt, opts || {});
    car.x += car.vx * dt;
    car.z += car.vz * dt;
    sense(car, track);
    car.touching = null;
    car.impactSpeed = 0;
    BDR.barriers.resolve(car, track);
    // Visual body motion: lean against cornering, dip under braking. Never a shake.
    car.roll = approach(car.roll, clamp(-car.lateralG * 0.035, -0.06, 0.06), dt * 0.4);
    car.pitch = approach(car.pitch, clamp(car.longG * 0.02, -0.03, 0.03), dt * 0.3);
  }

  BDR.physics = { createCar, place, step, sense, models, steerAngle, playerSteer, roadSteer, playerControls, MIN_SPEED, surfaceFactors, longitudinal, pedals, settle, aeroGrip, G };
})();
