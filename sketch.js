let bridge;
let simEnabled = true;
let cam;
let camReady = false;

let rotationEnabled = true;
let rotationSpeedScale = 1.0;
let wavePulseEnabled = true; // Set false (or press B) so holding a bend stays steady instead of cycling back

const REST_VAL = 600;
const MIN_VAL = 350;
const MAX_VAL = 850;

let spinPhase1 = 0;
let spinPhase2 = 0;
let lastMillis = 0;

function setup() {
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1);
  imageMode(CENTER);
  lastMillis = millis();

  bridge = new SerialBridge({
    board: "ESP32",
    baudRate: 115200,
    names: ["strain", "sensor1", "sensor2"],
    smoothing: 0.14,
  });

  window.initSerialUI(bridge, {
    toggleSim: () => {
      simEnabled = !simEnabled;
      return simEnabled;
    },
  });

  cam = createCapture(VIDEO, () => {
    camReady = true;
  });
  cam.size(320, 240);
  cam.hide();
}

function draw() {
  background(0);

  const now = millis();
  const dt = min((now - lastMillis) * 0.001, 0.1);
  lastMillis = now;

  if (!bridge.isConnected && simEnabled) {
    const t = now * 0.001;
    const wave = sin(t * 0.7) * 210 + cos(t * 0.25) * 60;
    const simVal = constrain(REST_VAL + wave, MIN_VAL, MAX_VAL);
    bridge.setSimulatedValues([Math.round(simVal), 500, 500]);
  } else {
    bridge.updateSmoothing();
  }

  const name0 = bridge.names[0];
  const val =
    name0 && typeof bridge.smooth[name0] === "number"
      ? bridge.smooth[name0]
      : REST_VAL;

  // Negative = bend below 600, Positive = bend above 600
  const signedBend =
    val < REST_VAL
      ? -constrain(map(val, REST_VAL, MIN_VAL, 0, 1), 0, 1)
      : constrain(map(val, REST_VAL, MAX_VAL, 0, 1), 0, 1);

  if (!camReady || cam.width === 0 || cam.height === 0) {
    drawStatus(val, signedBend);
    return;
  }

  drawKaleidoscopeField(now * 0.001, dt, signedBend);
  drawStatus(val, signedBend);
}

function drawWedgeRing(
  segments,
  radius,
  angleOffset,
  mirrorMode,
  imgW,
  imgH,
  driftX,
  driftY,
  alpha,
) {
  const step = TWO_PI / segments;

  for (let i = 0; i < segments; i++) {
    const a0 = angleOffset + i * step;
    const a1 = a0 + step;
    const isOdd = i % 2 === 1;

    push();
    translate(width * 0.5, height * 0.5);

    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.moveTo(0, 0);
    drawingContext.arc(0, 0, radius, a0, a1);
    drawingContext.closePath();
    drawingContext.clip();

    rotate((a0 + a1) * 0.5);
    if (isOdd) {
      if (mirrorMode === "x") scale(-1, 1);
      else scale(1, -1);
    }

    tint(255, alpha);
    image(cam, driftX, driftY, imgW, imgH);
    drawingContext.restore();
    pop();
  }
}

function drawKaleidoscopeField(t, dt, signedBend) {
  const absBend = abs(signedBend);
  const dir = signedBend >= 0 ? 1 : -1;

  const fullRadius = dist(0, 0, width * 0.5, height * 0.5) * 1.25;
  const aspect = cam.height / cam.width;

  // When wavePulseEnabled is false, scale and drift hold steady for your current bend
  const scaleFactor = wavePulseEnabled
    ? 1.25 - absBend * 0.15
    : 1.25 - signedBend * 0.15;

  const baseW = fullRadius * scaleFactor;
  const baseH = baseW * aspect;

  const effectiveScale = rotationEnabled ? rotationSpeedScale : 0;
  const angVel1 = dir * (0.22 + absBend * 1.05) * effectiveScale;
  const angVel2 = -dir * (0.34 + absBend * 1.35) * effectiveScale;

  spinPhase1 += angVel1 * dt;
  spinPhase2 += angVel2 * dt;

  const driftMag = min(width, height) * (0.06 + absBend * 0.14);
  const dx1 = wavePulseEnabled
    ? cos(t * 0.8 * dir) * driftMag
    : signedBend * driftMag;
  const dy1 = wavePulseEnabled
    ? sin(t * 0.65 * dir) * driftMag
    : absBend * driftMag * 0.5;

  const dx2 = wavePulseEnabled
    ? sin(t * 1.0 * dir + 1.1) * driftMag * 0.85
    : -signedBend * driftMag * 0.75;
  const dy2 = wavePulseEnabled
    ? cos(t * 0.85 * dir + 1.9) * driftMag * 0.85
    : -absBend * driftMag * 0.5;

  drawWedgeRing(12, fullRadius, spinPhase1, "y", baseW, baseH, dx1, dy1, 245);

  drawWedgeRing(
    8,
    fullRadius,
    spinPhase2,
    "x",
    baseW * 0.9,
    baseH * 0.9,
    dx2,
    dy2,
    125 * (0.35 + absBend * 0.65),
  );
}

function keyPressed() {
  const activeTag = document.activeElement && document.activeElement.tagName;
  if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

  if (key === "r" || key === "R" || key === " ") {
    rotationEnabled = !rotationEnabled;
    return false;
  }

  if (key === "b" || key === "B") {
    wavePulseEnabled = !wavePulseEnabled;
  }

  if (key === "[" || key === "-") {
    rotationEnabled = true;
    rotationSpeedScale = max(0, Number((rotationSpeedScale - 0.2).toFixed(2)));
    if (rotationSpeedScale === 0) rotationEnabled = false;
  }

  if (key === "]" || key === "=" || key === "+") {
    rotationEnabled = true;
    rotationSpeedScale = min(
      4.0,
      Number((rotationSpeedScale + 0.2).toFixed(2)),
    );
  }
}

function drawStatus(val, signedBend) {
  push();
  noStroke();
  fill(235, 226, 208, 170);
  textFont("monospace");
  textSize(12);
  const rotState = rotationEnabled
    ? `${rotationSpeedScale.toFixed(1)}x`
    : "OFF";
  const waveState = wavePulseEnabled ? "ON" : "HOLD";
  text(
    `${bridge.names[0] || "strain"}: ${val.toFixed(0)}  bend: ${signedBend.toFixed(2)}  rot: ${rotState}  wave: ${waveState}  [R: rot, B: wave, [/]: speed]`,
    16,
    height - 20,
  );
  pop();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
