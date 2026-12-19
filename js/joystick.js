/**
 * AxisStick
 *
 * Kontrol proporsional 1-sumbu berbasis Pointer Events yang mendukung
 * multi-touch (setiap stick melacak pointerId-nya sendiri) dan auto-center
 * ketika jari dilepas.
 *
 * - orientation: "vertical"   -> atas = +100, bawah = -100 (Throttle)
 * - orientation: "horizontal" -> kiri = -100, kanan = +100 (Steering)
 */
export class AxisStick {
  constructor(trackEl, thumbEl, { orientation = "vertical", onChange } = {}) {
    this.trackEl = trackEl;
    this.thumbEl = thumbEl;
    this.orientation = orientation;
    this.onChange = onChange || (() => {});

    this.activePointerId = null;
    this.value = 0; // -100 .. +100

    this._bindEvents();
    this._renderThumb();
  }

  getValue() {
    return this.value;
  }

  reset() {
    this.activePointerId = null;
    this.trackEl.classList.remove("active");
    this._setValue(0);
  }

  _bindEvents() {
    this.trackEl.addEventListener("pointerdown", (e) => {
      if (this.activePointerId !== null) return;
      e.preventDefault();
      this.activePointerId = e.pointerId;
      this.trackEl.setPointerCapture(e.pointerId);
      this.trackEl.classList.add("active");
      this._updateFromPointer(e);
    });

    this.trackEl.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      this._updateFromPointer(e);
    });

    const release = (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      this.reset();
    };

    this.trackEl.addEventListener("pointerup", release);
    this.trackEl.addEventListener("pointercancel", release);
    this.trackEl.addEventListener("lostpointercapture", release);

    window.addEventListener("resize", () => this._renderThumb());
  }

  _updateFromPointer(event) {
    const rect = this.trackEl.getBoundingClientRect();
    const thumbSize = this.thumbEl.offsetWidth || 64;
    const halfThumb = thumbSize / 2;

    let normalized = 0; // -1 .. +1
    if (this.orientation === "vertical") {
      const maxTravel = Math.max(1, rect.height / 2 - halfThumb - 6);
      const centerY = rect.top + rect.height / 2;
      // Atas = positif (+1), bawah = negatif (-1)
      normalized = (centerY - event.clientY) / maxTravel;
    } else {
      const maxTravel = Math.max(1, rect.width / 2 - halfThumb - 6);
      const centerX = rect.left + rect.width / 2;
      // Kanan = positif (+1), kiri = negatif (-1)
      normalized = (event.clientX - centerX) / maxTravel;
    }

    normalized = Math.max(-1, Math.min(1, normalized));
    this._setValue(Math.round(normalized * 100));
  }

  _setValue(nextValue) {
    this.value = Math.max(-100, Math.min(100, nextValue));
    this._renderThumb();
    this.onChange(this.value);
  }

  _renderThumb() {
    const rect = this.trackEl.getBoundingClientRect();
    const thumbSize = this.thumbEl.offsetWidth || 64;
    const halfThumb = thumbSize / 2;
    const ratio = this.value / 100;

    if (this.orientation === "vertical") {
      const maxTravel = Math.max(0, rect.height / 2 - halfThumb - 6);
      const offsetY = -ratio * maxTravel;
      this.thumbEl.style.transform = `translate(0px, ${offsetY.toFixed(1)}px)`;
    } else {
      const maxTravel = Math.max(0, rect.width / 2 - halfThumb - 6);
      const offsetX = ratio * maxTravel;
      this.thumbEl.style.transform = `translate(${offsetX.toFixed(1)}px, 0px)`;
    }
  }
}
