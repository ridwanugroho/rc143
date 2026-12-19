/**
 * BleRcClient
 *
 * Modul khusus komunikasi Web Bluetooth ke ESP32-C3 (RC-Truck-143).
 * Mengirim paket biner 3-byte [0xAA, int8 steering, int8 throttle] menggunakan
 * writeValueWithoutResponse (low latency) dengan proteksi anti-GATT-busy.
 */

export const BLE_CONFIG = Object.freeze({
  DEVICE_NAME_PREFIX: "RC-Truck",
  SERVICE_UUID: "4fafc201-1fb5-459e-8fcc-c5c9c331914b",
  CHAR_CONTROL_UUID: "beb5483e-36e1-4688-b7f5-ea07361b26a8",
  CHAR_TELEMETRY_UUID: "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
  BINARY_HEADER: 0xaa,
});

export class BleRcClient {
  constructor({ onStatusChange, onTelemetry } = {}) {
    this.onStatusChange = onStatusChange || (() => {});
    this.onTelemetry = onTelemetry || (() => {});

    this.device = null;
    this.server = null;
    this.controlChar = null;
    this.telemetryChar = null;

    this.connected = false;
    this.isWriting = false;
    this.txCount = 0;

    this._boundOnDisconnected = this._handleDisconnected.bind(this);
    this._boundOnTelemetryChanged = this._handleTelemetryChanged.bind(this);
  }

  static isSupported() {
    return typeof navigator !== "undefined" && Boolean(navigator.bluetooth);
  }

  isConnected() {
    return this.connected && Boolean(this.controlChar);
  }

  async connect() {
    if (!BleRcClient.isSupported()) {
      throw new Error("Web Bluetooth tidak didukung oleh browser ini.");
    }

    this.onStatusChange("connecting", "Memindai perangkat RC-Truck-143...");

    const device = await navigator.bluetooth.requestDevice({
      filters: [
        { services: [BLE_CONFIG.SERVICE_UUID] },
        { namePrefix: BLE_CONFIG.DEVICE_NAME_PREFIX },
      ],
      optionalServices: [BLE_CONFIG.SERVICE_UUID],
    });

    this.device = device;
    this.device.addEventListener("gattserverdisconnected", this._boundOnDisconnected);

    this.onStatusChange("connecting", `Menyambung ke ${device.name || "RC-Truck-143"}...`);
    this.server = await device.gatt.connect();

    const service = await this.server.getPrimaryService(BLE_CONFIG.SERVICE_UUID);
    this.controlChar = await service.getCharacteristic(BLE_CONFIG.CHAR_CONTROL_UUID);

    try {
      this.telemetryChar = await service.getCharacteristic(BLE_CONFIG.CHAR_TELEMETRY_UUID);
      await this.telemetryChar.startNotifications();
      this.telemetryChar.addEventListener(
        "characteristicvaluechanged",
        this._boundOnTelemetryChanged
      );
    } catch (err) {
      // Telemetri bersifat opsional — kendali tetap jalan meski notify gagal
      console.warn("Telemetry notify tidak aktif:", err);
      this.telemetryChar = null;
    }

    this.connected = true;
    this.isWriting = false;
    this.txCount = 0;
    this.onStatusChange("connected", `Terhubung ke ${device.name || "RC-Truck-143"}`);
  }

  async disconnect() {
    if (this.connected) {
      // Kirim perintah stop netral sebelum memutus koneksi
      await this.sendControl(0, 0, { force: true });
    }
    if (this.device && this.device.gatt && this.device.gatt.connected) {
      this.device.gatt.disconnect();
    } else {
      this._handleDisconnected();
    }
  }

  /**
   * Kirim perintah steering (-100..100) & throttle (-100..100) dalam paket biner 3-byte.
   * Mengembalikan true jika paket berhasil dikirim.
   */
  async sendControl(steering, throttle, { force = false } = {}) {
    if (!this.isConnected()) {
      return false;
    }

    // Hindari error "GATT operation already in progress" di Chrome Android
    if (this.isWriting && !force) {
      return false;
    }

    const s = Math.max(-100, Math.min(100, Math.round(steering)));
    const t = Math.max(-100, Math.min(100, Math.round(throttle)));

    // Byte 0: 0xAA, Byte 1: int8 steering, Byte 2: int8 throttle
    const payload = new Uint8Array([
      BLE_CONFIG.BINARY_HEADER,
      s & 0xff,
      t & 0xff,
    ]);

    this.isWriting = true;
    try {
      if (typeof this.controlChar.writeValueWithoutResponse === "function") {
        await this.controlChar.writeValueWithoutResponse(payload);
      } else {
        await this.controlChar.writeValue(payload);
      }
      this.txCount += 1;
      return true;
    } catch (err) {
      console.warn("Gagal kirim BLE:", err);
      return false;
    } finally {
      this.isWriting = false;
    }
  }

  _handleTelemetryChanged(event) {
    const decoder = new TextDecoder("utf-8");
    const text = decoder.decode(event.target.value);
    this.onTelemetry(text);
  }

  _handleDisconnected() {
    if (this.telemetryChar) {
      this.telemetryChar.removeEventListener(
        "characteristicvaluechanged",
        this._boundOnTelemetryChanged
      );
    }
    if (this.device) {
      this.device.removeEventListener("gattserverdisconnected", this._boundOnDisconnected);
    }

    this.connected = false;
    this.isWriting = false;
    this.controlChar = null;
    this.telemetryChar = null;
    this.server = null;
    this.onStatusChange("disconnected", "Terputus — siap scan BLE");
  }
}
