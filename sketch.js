const W = 720;
const H = 460;
const BORDER = 28;
const LIGHT_RADIUS = 105;
const CAVE = { x: 600, archY: 236, floor: 280, radius: 50 };
const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18";

const levels = [
  { name: "Easy", count: 8, wander: 0, rocks: [] },
  {
    name: "Medium",
    count: 12,
    wander: 0,
    rocks: [
      { x: 315, y: 150, r: 38 },
      { x: 425, y: 323, r: 39 }
    ]
  },
  {
    name: "Hard",
    count: 16,
    wander: 0.1,
    rocks: [
      { x: 240, y: 145, r: 36 },
      { x: 345, y: 327, r: 43 },
      { x: 475, y: 180, r: 38 }
    ]
  }
];

let level = 0;
let bats = [];
let won = false;
let mode = "pointer";
let pointer, hand, tilt;
let beam = { x: W / 2, y: H / 2 };
let message, levelMenu, winPanel, winTitle, nextButton, recenter;

let camera, tracker;
let inputSession = 0;
let lastVideoFrame = -1;
let lastScan = -Infinity;
let handTime = -Infinity;
let orientationTime = -Infinity;
let tiltTime = -Infinity;
let tiltCenter, motionTimeout;

function setup() {
  document.body.style.margin = "0";
  document.body.style.background = "#101823";
  document.body.style.color = "#F2F6FA";

  // Scale the display to the browser while keeping the game coordinates fixed.
  const app = createDiv()
    .style("width", "calc(100% - 32px)")
    .style("max-width", "max(360px, calc((100dvh - 160px) * 1.5652))")
    .style("margin", "16px auto")
    .style("font-family", "system-ui, sans-serif");

  createElement("h2", "Shadow Sweep").parent(app)
    .style("margin", "0 0 6px");

  createP("Move the light behind the bats to push them into the cave.")
    .parent(app).style("margin", "0 0 10px");

  const stage = createDiv().parent(app).style("position", "relative");
  const canvas = createCanvas(W, H);
  canvas.parent(stage)
    .style("width", "100%")
    .style("height", "auto")
    .style("display", "block")
    .style("touch-action", "none");

  function readPointer(event) {
    const bounds = canvas.elt.getBoundingClientRect();
    pointer = {
      x: constrain((event.clientX - bounds.left) * W / bounds.width, 0, W),
      y: constrain((event.clientY - bounds.top) * H / bounds.height, 0, H)
    };
  }

  canvas.elt.addEventListener("pointermove", readPointer);
  canvas.elt.addEventListener("pointerdown", event => {
    canvas.elt.setPointerCapture(event.pointerId);
    readPointer(event);
  });
  canvas.elt.addEventListener("pointerleave", () => { pointer = undefined; });
  canvas.elt.addEventListener("pointercancel", () => { pointer = undefined; });
  canvas.elt.addEventListener("pointerup", event => {
    if (event.pointerType === "touch") pointer = undefined;
  });

  winPanel = createDiv().parent(stage)
    .style("position", "absolute")
    .style("top", "12%")
    .style("left", "10%")
    .style("right", "10%")
    .style("text-align", "center")
    .style("padding", "12px")
    .style("background", "#101823")
    .style("color", "#CAFF63");

  winTitle = createElement("h3", "").parent(winPanel);
  nextButton = addButton(winPanel, "Next level", () => startLevel(level + 1));
  addButton(winPanel, "Play again", () => startLevel(level));

  const controls = createDiv().parent(app)
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "8px")
    .style("margin-top", "10px");

  addButton(controls, "Mouse / touch", usePointer);
  addButton(controls, "Hand tracking", enableHand);
  addButton(controls, "Phone tilt", enableTilt);
  recenter = addButton(controls, "Recenter tilt", () => {
    tiltCenter = undefined;
    tilt = undefined;
  });

  levelMenu = createSelect().parent(controls);
  levelMenu.attribute("aria-label", "Difficulty");
  levels.forEach((item, index) => levelMenu.option(item.name, String(index)));
  levelMenu.changed(() => startLevel(Number(levelMenu.value())));
  addButton(controls, "Restart", () => startLevel(level));

  message = createP("").parent(app).style("margin", "8px 0 0");
  message.attribute("role", "status");

  usePointer();
  startLevel(0);
}

function addButton(parent, label, action) {
  const element = createButton(label).parent(parent);
  element.elt.addEventListener("click", action);
  return element;
}

function startLevel(index) {
  level = index;
  levelMenu.selected(String(index));
  winPanel.hide();
  won = false;
  bats = [];

  const settings = levels[level];
  while (bats.length < settings.count) {
    const x = random(55, 490);
    const y = random(55, H - 55);
    if (settings.rocks.some(rock => dist(x, y, rock.x, rock.y) < rock.r + 20)) continue;
    if (bats.some(bat => dist(x, y, bat.x, bat.y) < 22)) continue;
    bats.push({ x, y, vx: 0, vy: 0, phase: random(TWO_PI), home: false });
  }
}

function draw() {
  const aim = getAim();

  if (aim) {
    const smoothing = mode === "pointer" ? 1 : 0.24;
    beam.x = lerp(beam.x, aim.x, smoothing);
    beam.y = lerp(beam.y, aim.y, smoothing);
  }

  background("#101823");
  noStroke();

  if (aim && !won) {
    for (let i = 7; i > 0; i--) {
      fill(202, 255, 99, 13);
      circle(beam.x, beam.y, LIGHT_RADIUS * 2 * i / 7);
    }
  }

  noFill();
  stroke("#354858");
  rect(BORDER, BORDER, W - 2 * BORDER, H - 2 * BORDER, 10);
  drawCave();

  for (const rock of levels[level].rocks) {
    fill("#354758");
    stroke("#81939F");
    circle(rock.x, rock.y, rock.r * 2);
    noStroke();
    fill("#496071");
    circle(rock.x - rock.r / 4, rock.y - rock.r / 4, rock.r * 0.6);
  }

  let collected = 0;
  for (const bat of bats) {
    if (!bat.home && !won) moveBat(bat, Boolean(aim));
    drawBat(bat, collected, Boolean(aim));
    if (bat.home) collected++;
  }

  noStroke();
  fill("#F2F6FA");
  textSize(14);
  textAlign(LEFT, CENTER);
  text(
    levels[level].name + "    " + collected + " / " + bats.length + " bats in the cave",
    BORDER, 14
  );

  if (!won && collected === bats.length) {
    won = true;
    const lastLevel = level === levels.length - 1;
    winTitle.html(lastLevel ? "You win! Every bat is home." : "Level cleared!");
    if (lastLevel) nextButton.hide();
    else nextButton.show();
    winPanel.show();
  }
}

function drawCave() {
  push();
  translate(CAVE.x, CAVE.floor);

  fill("#3C474E");
  stroke("#8A979D");
  strokeWeight(2);
  beginShape();
  vertex(-82, 0);
  vertex(-80, -64);
  vertex(-72, -77);
  vertex(-59, -87);
  vertex(-56, -110);
  vertex(-35, -126);
  vertex(-27, -139);
  vertex(17, -145);
  vertex(28, -114);
  vertex(46, -112);
  vertex(54, -84);
  vertex(70, -84);
  vertex(79, -36);
  vertex(82, 0);
  endShape(CLOSE);

  stroke("#647279");
  strokeWeight(1.5);

  const marks = [
    [-77, -57, -55, -17], [-77, -42, -57, -7],
    [-70, -72, -49, -34], [-62, -80, -40, -40],
    [-55, -98, -27, -47], [-47, -109, -19, -56],
    [-36, -119, -5, -61], [-26, -131, 9, -61],
    [-16, -135, 19, -58], [-5, -137, 29, -63],
    [8, -140, 37, -75], [24, -112, 51, -58],
    [36, -107, 60, -54], [52, -81, 73, -33],
    [61, -70, 77, -23], [55, -37, 73, -5]
  ];

  for (const [x1, y1, x2, y2] of marks) {
    line(x1, y1, x2, y2);
  }

  const spring = CAVE.archY - CAVE.floor;
  fill("#080D13");
  stroke("#A7B4B9");
  strokeWeight(2);
  beginShape();
  vertex(-CAVE.radius, 0);

  for (let i = 0; i <= 32; i++) {
    const angle = Math.PI + Math.PI * i / 32;
    vertex(
      CAVE.radius * Math.cos(angle),
      spring + CAVE.radius * Math.sin(angle)
    );
  }

  vertex(CAVE.radius, 0);
  endShape(CLOSE);
  pop();
}

function moveBat(bat, lightOn) {
  const dx = bat.x - beam.x;
  const dy = bat.y - beam.y;
  const distance = Math.hypot(dx, dy);

  if (lightOn && distance < LIGHT_RADIUS) {
    const angle = Math.atan2(dy, dx);
    const force = 0.18 + 0.72 * (1 - distance / LIGHT_RADIUS);
    bat.vx += Math.cos(angle) * force;
    bat.vy += Math.sin(angle) * force;
  } else if (levels[level].wander) {
    const direction = bat.phase + millis() * 0.0015;
    bat.vx += Math.cos(direction) * levels[level].wander;
    bat.vy += Math.sin(direction) * levels[level].wander;
  }

  bat.vx *= 0.86;
  bat.vy *= 0.86;
  bat.x += bat.vx;
  bat.y += bat.vy;

  for (const rock of levels[level].rocks) {
    const dx = bat.x - rock.x;
    const dy = bat.y - rock.y;
    const gap = rock.r + 8;

    if (Math.hypot(dx, dy) < gap) {
      const angle = Math.atan2(dy, dx);
      const nx = Math.cos(angle);
      const ny = Math.sin(angle);
      bat.x = rock.x + nx * gap;
      bat.y = rock.y + ny * gap;

      const inward = bat.vx * nx + bat.vy * ny;
      if (inward < 0) {
        bat.vx -= inward * nx * 1.2;
        bat.vy -= inward * ny * 1.2;
      }
    }
  }

  const edge = BORDER + 8;

  if (bat.x < edge || bat.x > W - edge) {
    bat.x = constrain(bat.x, edge, W - edge);
    bat.vx *= -0.45;
  }

  if (bat.y < edge || bat.y > H - edge) {
    bat.y = constrain(bat.y, edge, H - edge);
    bat.vy *= -0.45;
  }

  const openingX = bat.x - CAVE.x;
  const aboveArch = Math.min(0, bat.y - CAVE.archY);
  if (bat.y <= CAVE.floor - 5 &&
      Math.hypot(openingX, aboveArch) <= CAVE.radius - 5) {
    bat.home = true;
  }
}

function drawBat(bat, caveIndex, lightOn) {
  let x = bat.x;
  let y = bat.y;
  const lit = lightOn && dist(x, y, beam.x, beam.y) < LIGHT_RADIUS;
  const flap = Math.sin(millis() * 0.018 + bat.phase);

  if (bat.home) {
    const outerRing = caveIndex < 10;
    const slot = outerRing ? caveIndex : caveIndex - 10;
    const slots = outerRing ? 10 : 6;
    const angle = slot * TWO_PI / slots + millis() * 0.00045;
    const radius = outerRing ? 30 : 14;
    x = CAVE.x + Math.cos(angle) * radius;
    y = CAVE.archY + Math.sin(angle) * radius * 0.7 + flap * 2;
  }

  push();
  translate(x, y);
  if (bat.home) scale(0.65);
  noStroke();

  const tipY = -4 + flap * 6;
  fill(bat.home ? "#A7D751" : lit ? "#E8F7A6" : "#A1B4C8");
  triangle(-3, -1, -17, tipY, -8, 6);
  triangle(-3, 1, -8, 6, -4, 7);
  triangle(3, -1, 17, tipY, 8, 6);
  triangle(3, 1, 8, 6, 4, 7);

  fill(bat.home ? "#CAFF63" : lit ? "#F2FFC9" : "#DEE8F3");
  ellipse(0, 1, 10, 13);
  triangle(-5, -3, -4, -10, 0, -4);
  triangle(5, -3, 4, -10, 0, -4);

  fill("#101823");
  circle(-2, -2, 2);
  circle(2, -2, 2);
  pop();
}

function getAim() {
  const now = performance.now();

  if (mode === "hand") {
    scanHand(now);
    return now - handTime < 250 ? hand : undefined;
  }

  if (mode === "tilt") {
    return now - tiltTime < 650 ? tilt : undefined;
  }

  return pointer;
}

function usePointer() {
  inputSession++;

  if (camera) {
    camera.srcObject?.getTracks().forEach(track => track.stop());
    camera = undefined;
  }

  hand = undefined;
  handTime = -Infinity;
  clearTimeout(motionTimeout);
  window.removeEventListener("deviceorientation", readOrientation);
  window.removeEventListener("devicemotion", readAcceleration);
  recenter.hide();
  mode = "pointer";
  message.html("Move your mouse or drag a finger to move the light.");
}

async function enableHand() {
  usePointer();
  const session = inputSession;

  try {
    message.html("Allow camera access, then hold up your index finger.");

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 480 } },
      audio: false
    });

    if (session !== inputSession) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }

    camera = document.createElement("video");
    camera.playsInline = true;
    camera.muted = true;
    camera.srcObject = stream;
    await camera.play();
    if (session !== inputSession) return;

    if (!tracker) {
      message.html("Loading hand tracking…");
      const { FilesetResolver, HandLandmarker } =
        await import(VISION + "/vision_bundle.mjs");
      const files = await FilesetResolver.forVisionTasks(VISION + "/wasm");
      if (session !== inputSession) return;

      const model = await HandLandmarker.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "CPU"
        },
        runningMode: "VIDEO",
        numHands: 1
      });

      if (session !== inputSession) {
        model.close();
        return;
      }

      tracker = model;
    }

    lastVideoFrame = -1;
    mode = "hand";
    message.html("Move your index finger to move the light. Keep your hand in camera view.");
  } catch (error) {
    if (session !== inputSession) return;
    usePointer();
    message.html("Camera unavailable. Try opening the sketch in its own tab or use mouse / touch.");
    console.warn(error);
  }
}

function scanHand(now) {
  if (!camera || camera.readyState < 2 || now - lastScan < 50 ||
      camera.currentTime === lastVideoFrame) return;

  lastScan = now;
  lastVideoFrame = camera.currentTime;

  try {
    const finger = tracker.detectForVideo(camera, now).landmarks[0]?.[8];
    if (!finger) return;

    hand = {
      x: constrain((0.85 - finger.x) / 0.70, 0, 1) * W,
      y: constrain((finger.y - 0.15) / 0.70, 0, 1) * H
    };
    handTime = now;
  } catch (error) {
    usePointer();
    message.html("Hand tracking stopped. Turn it on again or use mouse / touch.");
    console.warn(error);
  }
}

async function enableTilt() {
  usePointer();
  const session = inputSession;
  const sensors = [window.DeviceOrientationEvent, window.DeviceMotionEvent]
    .filter(Boolean);

  try {
    if (!window.isSecureContext || sensors.length === 0) throw new Error();

    const results = await Promise.allSettled(sensors.map(sensor =>
      typeof sensor.requestPermission === "function"
        ? sensor.requestPermission()
        : "granted"
    ));

    if (session !== inputSession) return;

    const allowed = results.some(result =>
      result.status === "fulfilled" && result.value === "granted"
    );
    if (!allowed) throw new Error();
  } catch (error) {
    if (session !== inputSession) return;
    message.html("Phone motion is unavailable here. Try opening the sketch in its own tab or use touch.");
    return;
  }

  tiltCenter = undefined;
  tilt = undefined;
  tiltTime = -Infinity;
  orientationTime = -Infinity;
  mode = "tilt";
  recenter.show();

  window.addEventListener("deviceorientation", readOrientation);
  window.addEventListener("devicemotion", readAcceleration);
  message.html("Hold your phone comfortably, then tilt it to move the light.");

  motionTimeout = setTimeout(() => {
    if (!Number.isFinite(tiltTime)) {
      usePointer();
      message.html("No motion data received. Open the sketch in its own tab on your phone or use touch.");
    }
  }, 2500);
}

function readOrientation(event) {
  if (!Number.isFinite(event.gamma) || !Number.isFinite(event.beta)) return;
  orientationTime = performance.now();
  aimFromTilt(event.gamma, event.beta, "orientation");
}

function readAcceleration(event) {
  if (performance.now() - orientationTime < 550) return;

  const gravity = event.accelerationIncludingGravity;
  if (!gravity || !Number.isFinite(gravity.x) ||
      !Number.isFinite(gravity.y)) return;

  const magnitude = Math.hypot(gravity.x, gravity.y, gravity.z ?? 0);
  if (magnitude < 2) return;

  const degreesPerRadian = 180 / Math.PI;
  const x = Math.asin(constrain(gravity.x / magnitude, -1, 1)) * degreesPerRadian;
  const y = Math.asin(constrain(-gravity.y / magnitude, -1, 1)) * degreesPerRadian;
  aimFromTilt(x, y, "acceleration");
}

function aimFromTilt(x, y, source) {
  const rotation = window.screen.orientation?.angle ?? window.orientation ?? 0;

  if (!tiltCenter || tiltCenter.source !== source ||
      tiltCenter.rotation !== rotation) {
    tiltCenter = { x, y, source, rotation };
  }

  const angle = rotation * Math.PI / 180;
  const dx = x - tiltCenter.x;
  const dy = y - tiltCenter.y;
  const screenX = dx * Math.cos(angle) + dy * Math.sin(angle);
  const screenY = -dx * Math.sin(angle) + dy * Math.cos(angle);

  tilt = {
    x: W * constrain(0.5 + screenX / 44, 0, 1),
    y: H * constrain(0.5 + screenY / 44, 0, 1)
  };
  tiltTime = performance.now();
}
