import { BleRcClient } from "./bleClient.js?v=1.1";
import { AxisStick } from "./joystick.js?v=1.1";

const STORAGE_KEY = "rc_truck_143_settings_v1";
const TX_INTERVAL_MS = 33; // ~30 Hz (sangat aman terhadap Failsafe 500ms di ESP32)

const DEFAULT_SETTINGS = Object.freeze({
  maxPower: 70,
  trim: 0,
  steeringLeftCutoff: 100,
  steeringRightCutoff: 100,
  expo: 25,
  deadzone: 5,
  invertSteering: false,
  invertThrottle: false,
});

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULT_SETTINGS, ...parsed };
    // Pastikan seluruh nilai numerik valid (hindari NaN/undefined dari storage lama)
    merged.maxPower = Number.isFinite(Number(merged.maxPower)) ? Number(merged.maxPower) : DEFAULT_SETTINGS.maxPower;
    merged.trim = Number.isFinite(Number(merged.trim)) ? Number(merged.trim) : DEFAULT_SETTINGS.trim;
    merged.steeringLeftCutoff = Number.isFinite(Number(merged.steeringLeftCutoff))
      ? Number(merged.steeringLeftCutoff)
      : DEFAULT_SETTINGS.steeringLeftCutoff;
    merged.steeringRightCutoff = Number.isFinite(Number(merged.steeringRightCutoff))
      ? Number(merged.steeringRightCutoff)
      : DEFAULT_SETTINGS.steeringRightCutoff;
    merged.expo = Number.isFinite(Number(merged.expo)) ? Number(merged.expo) : DEFAULT_SETTINGS.expo;
    merged.deadzone = Number.isFinite(Number(merged.deadzone)) ? Number(merged.deadzone) : DEFAULT_SETTINGS.deadzone;
    merged.invertSteering = Boolean(merged.invertSteering);
    merged.invertThrottle = Boolean(merged.invertThrottle);
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Abaikan jika storage dibatasi private mode
  }
}

/**
 * Terapkan deadzone & kurva expo untuk membuat gerak kecil lebih presisi
 * (sangat terasa manfaatnya untuk truk RC skala 1:43).
 */
function shapeAxis(rawPct, { deadzone, expo, invert }) {
  let val = Math.max(-100, Math.min(100, rawPct));
  if (Math.abs(val) < deadzone) {
    return 0;
  }

  // Re-scale setelah deadzone agar transisi mulai dari 0 tetap mulus
  const sign = val < 0 ? -1 : 1;
  const norm = (Math.abs(val) - deadzone) / Math.max(1, 100 - deadzone);

  // Expo: y = (1 - e) * x + e * x^3
  const e = Math.max(0, Math.min(0.8, expo / 100));
  const curved = (1 - e) * norm + e * norm * norm * norm;

  let out = Math.round(sign * curved * 100);
  if (invert) out = -out;
  return Math.max(-100, Math.min(100, out));
}

// =============================================================================
// Inisialisasi DOM & State Aplikasi
// =============================================================================
const els = {
  statusDot: document.getElementById("statusDot"),
  statusText: document.getElementById("statusText"),
  telemetryText: document.getElementById("telemetryText"),
  compatBanner: document.getElementById("compatBanner"),
  btnConnect: document.getElementById("btnConnect"),
  btnFullscreen: document.getElementById("btnFullscreen"),
  btnSettings: document.getElementById("btnSettings"),
  btnCloseSettings: document.getElementById("btnCloseSettings"),
  btnResetSettings: document.getElementById("btnResetSettings"),
  btnEstop: document.getElementById("btnEstop"),
  settingsModal: document.getElementById("settingsModal"),

  throttleTrack: document.getElementById("throttleTrack"),
  throttleThumb: document.getElementById("throttleThumb"),
  throttleVal: document.getElementById("throttleVal"),

  steeringTrack: document.getElementById("steeringTrack"),
  steeringThumb: document.getElementById("steeringThumb"),
  steeringVal: document.getElementById("steeringVal"),

  txRateVal: document.getElementById("txRateVal"),
  txCountVal: document.getElementById("txCountVal"),
  powerLimitBadge: document.getElementById("powerLimitBadge"),

  powerSlider: document.getElementById("powerSlider"),
  trimSlider: document.getElementById("trimSlider"),
  trimVal: document.getElementById("trimVal"),
  steeringLeftCutoffSlider: document.getElementById("steeringLeftCutoffSlider"),
  steeringLeftCutoffVal: document.getElementById("steeringLeftCutoffVal"),
  steeringRightCutoffSlider: document.getElementById("steeringRightCutoffSlider"),
  steeringRightCutoffVal: document.getElementById("steeringRightCutoffVal"),
  expoSlider: document.getElementById("expoSlider"),
  expoVal: document.getElementById("expoVal"),
  deadzoneSlider: document.getElementById("deadzoneSlider"),
  deadzoneVal: document.getElementById("deadzoneVal"),
  invertSteering: document.getElementById("invertSteering"),
  invertThrottle: document.getElementById("invertThrottle"),
};

let settings = loadSettings();
const keyState = { up: false, down: false, left: false, right: false };
let txInLastSecond = 0;

if (!BleRcClient.isSupported()) {
  els.compatBanner.classList.remove("hidden");
}

// =============================================================================
// Komponen Stick & BLE Client
// =============================================================================
const throttleStick = new AxisStick(els.throttleTrack, els.throttleThumb, {
  orientation: "vertical",
});

const steeringStick = new AxisStick(els.steeringTrack, els.steeringThumb, {
  orientation: "horizontal",
});

const ble = new BleRcClient({
  onStatusChange: (state, message) => {
    els.statusText.textContent = message;
    els.statusDot.classList.remove("connecting", "connected");
    els.btnConnect.classList.remove("connected");

    if (state === "connecting") {
      els.statusDot.classList.add("connecting");
      els.btnConnect.textContent = "Connecting...";
      els.btnConnect.disabled = true;
    } else if (state === "connected") {
      els.statusDot.classList.add("connected");
      els.btnConnect.classList.add("connected");
      els.btnConnect.textContent = "Disconnect";
      els.btnConnect.disabled = false;
    } else {
      els.btnConnect.textContent = "Connect BLE";
      els.btnConnect.disabled = false;
      els.telemetryText.textContent = "TELEM: --";
      els.txRateVal.textContent = "0 Hz";
    }
  },
  onTelemetry: (text) => {
    els.telemetryText.textContent = text;
  },
});

// =============================================================================
// Sinkronisasi UI Pengaturan Tuning
// =============================================================================
function syncSettingsUI() {
  els.powerSlider.value = String(settings.maxPower);
  els.powerLimitBadge.textContent = `${settings.maxPower}%`;

  els.trimSlider.value = String(settings.trim);
  els.trimVal.textContent = settings.trim > 0 ? `+${settings.trim}` : String(settings.trim);

  els.steeringLeftCutoffSlider.value = String(settings.steeringLeftCutoff);
  els.steeringLeftCutoffVal.textContent = `${settings.steeringLeftCutoff}%`;

  els.steeringRightCutoffSlider.value = String(settings.steeringRightCutoff);
  els.steeringRightCutoffVal.textContent = `${settings.steeringRightCutoff}%`;

  els.expoSlider.value = String(settings.expo);
  els.expoVal.textContent = `${settings.expo}%`;

  els.deadzoneSlider.value = String(settings.deadzone);
  els.deadzoneVal.textContent = `${settings.deadzone}%`;

  els.invertSteering.checked = settings.invertSteering;
  els.invertThrottle.checked = settings.invertThrottle;
}

syncSettingsUI();

function updateSetting(key, value) {
  settings[key] = value;
  saveSettings(settings);
  syncSettingsUI();
}

function bindRangeSetting(inputEl, key) {
  const handler = () => updateSetting(key, Number(inputEl.value));
  inputEl.addEventListener("input", handler);
  inputEl.addEventListener("change", handler);
}

bindRangeSetting(els.powerSlider, "maxPower");
bindRangeSetting(els.trimSlider, "trim");
bindRangeSetting(els.steeringLeftCutoffSlider, "steeringLeftCutoff");
bindRangeSetting(els.steeringRightCutoffSlider, "steeringRightCutoff");
bindRangeSetting(els.expoSlider, "expo");
bindRangeSetting(els.deadzoneSlider, "deadzone");
els.invertSteering.addEventListener("change", () =>
  updateSetting("invertSteering", els.invertSteering.checked)
);
els.invertThrottle.addEventListener("change", () =>
  updateSetting("invertThrottle", els.invertThrottle.checked)
);

els.btnSettings.addEventListener("click", () => els.settingsModal.classList.remove("hidden"));
els.btnCloseSettings.addEventListener("click", () => els.settingsModal.classList.add("hidden"));
els.settingsModal.addEventListener("click", (e) => {
  if (e.target === els.settingsModal) els.settingsModal.classList.add("hidden");
});
els.btnResetSettings.addEventListener("click", () => {
  settings = { ...DEFAULT_SETTINGS };
  saveSettings(settings);
  syncSettingsUI();
});

// =============================================================================
// Aksi Tombol Utama & Keamanan
// =============================================================================
els.btnConnect.addEventListener("click", async () => {
  if (ble.isConnected()) {
    await ble.disconnect();
    return;
  }

  try {
    await ble.connect();
  } catch (err) {
    // User batal memilih perangkat atau error BLE
    els.statusText.textContent = err?.message || "Koneksi BLE dibatalkan";
    els.statusDot.classList.remove("connecting", "connected");
    els.btnConnect.textContent = "Connect BLE";
    els.btnConnect.disabled = false;
  }
});

els.btnFullscreen.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock("landscape").catch(() => {});
      }
    } else {
      await document.exitFullscreen();
    }
  } catch {
    // Beberapa browser mobile tidak mendukung Fullscreen API
  }
});

function triggerEmergencyStop() {
  throttleStick.reset();
  steeringStick.reset();
  keyState.up = keyState.down = keyState.left = keyState.right = false;
  ble.sendControl(0, 0, { force: true });
}

els.btnEstop.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  triggerEmergencyStop();
});

// Keamanan: jika tab pindah ke background / layar mati, langsung reset stick & kirim stop
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    triggerEmergencyStop();
  }
});
window.addEventListener("blur", triggerEmergencyStop);

// =============================================================================
// Dukungan Keyboard Desktop (W/A/S/D & Arrow Keys) untuk Pengujian Meja
// =============================================================================
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  switch (e.code) {
    case "KeyW":
    case "ArrowUp":
      keyState.up = true;
      break;
    case "KeyS":
    case "ArrowDown":
      keyState.down = true;
      break;
    case "KeyA":
    case "ArrowLeft":
      keyState.left = true;
      break;
    case "KeyD":
    case "ArrowRight":
      keyState.right = true;
      break;
    case "Space":
      e.preventDefault();
      triggerEmergencyStop();
      break;
  }
});

window.addEventListener("keyup", (e) => {
  switch (e.code) {
    case "KeyW":
    case "ArrowUp":
      keyState.up = false;
      break;
    case "KeyS":
    case "ArrowDown":
      keyState.down = false;
      break;
    case "KeyA":
    case "ArrowLeft":
      keyState.left = false;
      break;
    case "KeyD":
    case "ArrowRight":
      keyState.right = false;
      break;
  }
});

// =============================================================================
// Perhitungan Output & Loop Pengiriman 30 Hz
// =============================================================================
function computeCommands() {
  const kbThrottle = (keyState.up ? 100 : 0) - (keyState.down ? 100 : 0);
  const kbSteering = (keyState.right ? 100 : 0) - (keyState.left ? 100 : 0);

  const rawThrottle = throttleStick.getValue() !== 0 ? throttleStick.getValue() : kbThrottle;
  const rawSteering = steeringStick.getValue() !== 0 ? steeringStick.getValue() : kbSteering;

  // Throttle: shape + skalakan dengan maxPower slider
  const shapedThrottle = shapeAxis(rawThrottle, {
    deadzone: settings.deadzone,
    expo: settings.expo,
    invert: settings.invertThrottle,
  });
  const finalThrottle = Math.round((shapedThrottle * settings.maxPower) / 100);

  // Steering: deadzone & expo dulu (sebelum invert), lalu petakan dari trim menuju
  // batas cutoff kiri (EPA L) dan cutoff kanan (EPA R) secara proporsional.
  const shapedSteering = shapeAxis(rawSteering, {
    deadzone: settings.deadzone,
    expo: settings.expo,
    invert: false,
  });

  const center = settings.trim;
  const leftTarget = settings.invertSteering
    ? Math.max(center, settings.steeringLeftCutoff)
    : Math.min(center, -settings.steeringLeftCutoff);
  const rightTarget = settings.invertSteering
    ? Math.min(center, -settings.steeringRightCutoff)
    : Math.max(center, settings.steeringRightCutoff);

  let finalSteering = center;
  if (shapedSteering < 0) {
    finalSteering = Math.round(center + (Math.abs(shapedSteering) / 100) * (leftTarget - center));
  } else if (shapedSteering > 0) {
    finalSteering = Math.round(center + (shapedSteering / 100) * (rightTarget - center));
  }
  finalSteering = Math.max(-100, Math.min(100, finalSteering));

  return { steering: finalSteering, throttle: finalThrottle };
}

setInterval(async () => {
  const { steering, throttle } = computeCommands();

  els.steeringVal.textContent = `${steering > 0 ? "+" : ""}${steering}%`;
  els.throttleVal.textContent = `${throttle > 0 ? "+" : ""}${throttle}%`;

  if (ble.isConnected()) {
    const sent = await ble.sendControl(steering, throttle);
    if (sent) {
      txInLastSecond += 1;
      els.txCountVal.textContent = String(ble.txCount);
    }
  }
}, TX_INTERVAL_MS);

// Hitung laju kirim aktual (Hz) setiap 1 detik
setInterval(() => {
  els.txRateVal.textContent = `${ble.isConnected() ? txInLastSecond : 0} Hz`;
  txInLastSecond = 0;
}, 1000);
