/* Weight Tracker card - bundled with the Weight Tracker integration. */
(() => {
  const LB_PER_KG = 2.20462262185;
  const KG_PER_LB = 0.45359237;
  const DAY = 86400000;
  const DOMAIN = "weight_tracker";
  const STORAGE_RANGE = "weight-tracker-card-range";
  const STORAGE_PERSON = "weight-tracker-card-person";
  const UNIT_KG = "kg";
  const UNIT_LB = "lb";
  const UNIT_ST = "st_lb";
  // Only plain colour values are accepted from card config: hex, rgb()/hsl(),
  // or a CSS variable. Anything else falls back to the palette.
  const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([0-9\s.,%/a-z-]+\)|var\(--[a-z0-9_-]+(,\s*[#a-z0-9\s.,%-]+)?\))$/i;
  // Escape a value before it is placed inside an HTML/SVG attribute.
  const escAttr = (v) => String(v)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  const SERIES_COLORS = {
    teal: "#1a9e8f",
    blue: "#2f74c9",
    violet: "#7c5cd6",
    amber: "#c58a10",
    rose: "#cf4f6e",
    green: "#3f8f43",
    indigo: "#4a57b8",
    slate: "#5b6b7c",
  };
  const SERIES_ORDER = ["teal", "blue", "violet", "amber", "rose", "green", "indigo", "slate"];
  const RANGES = [
    { chip: "1m", days: 30, text: "last month" },
    { chip: "3m", days: 91, text: "last 3 months" },
    { chip: "6m", days: 182, text: "last 6 months" },
    { chip: "1y", days: 365, text: "last year" },
    { chip: "All", days: 0, text: "all time" },
  ];
  const LEGACY_SENSOR = "sensor.weight_tracker_weight";
  const LEGACY_SWITCH = "switch.weight_tracker_imperial_units";
  const DEFAULTS = { days: 91 };

  // A Weight Tracker sensor carries its history and display unit as attributes.
  // "imperial_switch" is only there on sensors from older versions of the card.
  const findSensors = (hass) =>
    Object.keys(hass.states).filter((id) => {
      const a = hass.states[id].attributes;
      return id.startsWith("sensor.") && a && Array.isArray(a.entries)
        && ("unit" in a || "imperial_switch" in a);
    });

  const dayMs = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  const toLb10 = (kg) => Math.round(kg * LB_PER_KG * 10);

  function fmtWeight(kg, unit) {
    if (unit === UNIT_LB) return `${(kg * LB_PER_KG).toFixed(1)} lb`;
    if (unit === UNIT_ST) {
      const t = toLb10(kg);
      return `${Math.floor(t / 140)} st ${((t % 140) / 10).toFixed(1)} lb`;
    }
    return `${kg.toFixed(1)} kg`;
  }
  function fmtDelta(dkg, unit) {
    // Deltas use the small unit (kg, or lb for imperial). In stone+lb mode,
    // show lb until the change reaches 1 stone.
    const absLb10 = Math.round(Math.abs(dkg * LB_PER_KG) * 10);
    if (unit === UNIT_ST && absLb10 >= 140) {
      const sign = dkg < 0 ? "\u25BC" : "\u25B2";
      const st = Math.floor(absLb10 / 140);
      const lb = ((absLb10 % 140) / 10).toFixed(1);
      return `${sign} ${st} st ${lb} lb`;
    }
    const v = unit === UNIT_KG ? dkg : dkg * LB_PER_KG;
    const r = Math.round(Math.abs(v) * 10) / 10;
    const u = unit === UNIT_KG ? "kg" : "lb";
    if (r === 0) return `0.0 ${u}`;
    return `${v < 0 ? "\u25BC" : "\u25B2"} ${r.toFixed(1)} ${u}`;
  }
  function valueOnOrBefore(entries, ms) {
    let v = null;
    for (const [d, kg] of entries) {
      if (dayMs(d) <= ms) v = kg;
      else break;
    }
    return v;
  }
  function niceTicks(min, max, target = 4, steps = null) {
    const raw = (max - min) / target;
    let step;
    if (steps) {
      step = steps.find((x) => x >= raw) || steps[steps.length - 1];
    } else {
      const pow = Math.pow(10, Math.floor(Math.log10(raw)));
      const f = raw / pow;
      step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
    }
    const lo = Math.floor(min / step + 1e-9) * step;
    const hi = Math.ceil(max / step - 1e-9) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6));
    return { ticks, lo, hi, step };
  }

  const initials = (name) =>
    String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

  function makeAvatar(size, name, pic) {
    const el = document.createElement("span");
    el.className = "av";
    el.style.setProperty("--s", `${size}px`);
    if (pic) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = pic;
      img.addEventListener("error", () => { img.remove(); el.textContent = initials(name); });
      el.appendChild(img);
    } else {
      el.textContent = initials(name);
    }
    return el;
  }

  const CSS = `
    :host { display: block; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    ha-card { padding: 16px; }
    button { font: inherit; cursor: pointer; }
    .hdr { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 12px; }
    .title { font-size: 1.15rem; font-weight: 500; color: var(--primary-text-color); }
    .who { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .who.full { flex: 1 1 100%; }
    .who .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .av { --s: 28px; width: var(--s); height: var(--s); border-radius: 50%; overflow: hidden; flex: none;
      display: inline-flex; align-items: center; justify-content: center; font-size: calc(var(--s) * .4);
      font-weight: 500; background: var(--primary-color); color: var(--text-primary-color, #fff); }
    .av img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .people { display: flex; flex-wrap: wrap; gap: 8px; flex: 1 1 180px; min-width: 0; }
    .chip { display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--divider-color);
      background: transparent; color: var(--primary-text-color); border-radius: 999px; padding: 4px 14px 4px 4px; font-size: .9rem; }
    .chip.on { border-color: var(--primary-color); box-shadow: inset 0 0 0 1px var(--primary-color);
      background: var(--secondary-background-color); background: color-mix(in srgb, var(--primary-color) 16%, transparent); }
    .chip.icon { padding-right: 4px; }
    .scale { font-size: .8rem; color: var(--secondary-text-color); margin-top: 6px; }
    .seg { display: inline-flex; border: 1px solid var(--divider-color); border-radius: 999px; overflow: hidden; flex: none; margin-left: auto; }
    .seg button { border: 0; background: transparent; color: var(--secondary-text-color); padding: 5px 11px; font-size: .85rem; }
    .seg button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
    .msg { padding: 24px 8px; text-align: center; color: var(--secondary-text-color); }
    .headline { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 10px; margin: 14px 0 4px; }
    .big { font-size: 2.3rem; font-weight: 500; line-height: 1.1; color: var(--primary-text-color); }
    .sub { color: var(--secondary-text-color); font-size: .9rem; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0 18px; }
    .stat { background: var(--secondary-background-color); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .lab { font-size: .75rem; color: var(--secondary-text-color); }
    .val { font-size: .95rem; font-weight: 500; margin-top: 2px; color: var(--primary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .chart-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chips button { border: 1px solid var(--divider-color); background: transparent; color: var(--secondary-text-color); border-radius: 999px; padding: 3px 11px; font-size: .8rem; }
    .chips button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
    .chip .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
    .chip.off { opacity: .45; }
    .readout { font-size: .85rem; color: var(--secondary-text-color); min-height: 1.3em; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pvals { display: grid; gap: 7px; margin: 14px 0 16px; }
    .pval { display: flex; align-items: baseline; gap: 8px; font-size: .95rem; min-width: 0; }
    .pval .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; align-self: center; }
    .pval .n { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--secondary-text-color); }
    .pval .v { font-weight: 500; color: var(--primary-text-color); white-space: nowrap; }
    .pval .d { font-size: .85rem; color: var(--secondary-text-color); white-space: nowrap; }
    .pval.sel .n, .pval.sel .v { color: var(--primary-text-color); font-weight: 500; }
    .pval.muted { opacity: .5; }
    .chart { touch-action: pan-y; margin: 6px 0 16px; min-height: 120px; }
    .chart svg { display: block; width: 100%; height: auto; }
    .chart .msg { padding: 40px 8px; }
    .form { container-type: inline-size; display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; padding-top: 16px; border-top: 1px solid var(--divider-color); }
    .f { display: flex; flex-direction: column; gap: 4px; font-size: .75rem; color: var(--secondary-text-color); }
    .in { display: flex; align-items: center; gap: 6px; font-size: .9rem; }
    input, select { font: inherit; font-size: 1rem; color: var(--primary-text-color); background: var(--secondary-background-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 10px; min-width: 0; color-scheme: light dark; }
    input:focus, select:focus { outline: 2px solid var(--primary-color); outline-offset: -1px; }
    input[type=number] { width: 5.5rem; }
    .save { flex: 1 1 120px; max-width: 200px; margin-left: auto; border: 0; border-radius: 8px; padding: 10px 22px; font-weight: 500; background: var(--primary-color); color: var(--text-primary-color, #fff); }
    @container (max-width: 480px) { .save { max-width: none; margin-left: 0; } }
    .save:disabled { opacity: .6; cursor: default; }
    .hint { font-size: .8rem; color: var(--secondary-text-color); margin-top: 8px; }
    .status { font-size: .85rem; margin-top: 8px; min-height: 1.2em; }
    .status.ok { color: var(--success-color, #43a047); }
    .status.err { color: var(--error-color, #db4437); }
    details { margin-top: 12px; border-top: 1px solid var(--divider-color); padding-top: 8px; }
    summary { cursor: pointer; color: var(--secondary-text-color); font-size: .9rem; padding: 4px 0; }
    .row { display: flex; align-items: center; gap: 8px; padding: 7px 4px; border-radius: 8px; cursor: pointer; }
    .row:hover { background: var(--secondary-background-color); }
    .row .d { flex: 1; color: var(--primary-text-color); font-size: .9rem; }
    .row .w { color: var(--primary-text-color); font-weight: 500; font-size: .9rem; }
    .row .del { border: 0; background: transparent; color: var(--secondary-text-color); padding: 2px 8px; font-size: 1rem; border-radius: 6px; }
    .row .del:hover { color: var(--error-color, #db4437); }
  `;

  class WeightTrackerCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._hass = null;
      this._config = null;
      this._built = false;
      this._key = "";
      this._rangeIdx = 1;
      this._entries = [];
      this._unit = undefined;
      this._overlay = false;
      this._prefilled = false;
      this._dateTouched = false;
      this._geom = null;
      this._readoutDefault = "";
      this._statusTimer = null;
    }

    _cardId() {
      const c = this._config || {};
      if (Array.isArray(c.entities)) return c.entities.map((e) => (typeof e === "string" ? e : e.entity)).join(",");
      if (c.entities === "all") return "all";
      return c.entity || "default";
    }

    _rangeKey() {
      return `${STORAGE_RANGE}:${this._cardId()}`;
    }

    _personKey() {
      return `${STORAGE_PERSON}:${this._cardId()}`;
    }

    // Who this card can show: one person, or several on a joint card.
    _people(h) {
      const c = this._config;
      let list = null;
      if (Array.isArray(c.entities)) {
        list = c.entities
          .map((e) => (typeof e === "string" ? { entity: e } : { entity: e.entity, name: e.name, color: e.color }))
          .filter((e) => e.entity);
      } else if (c.entities === "all") {
        list = findSensors(h).map((entity) => ({ entity }));
      }
      if (list && list.length) return list;
      return [{ entity: c.entity || (h.states[LEGACY_SENSOR] ? LEGACY_SENSOR : findSensors(h)[0]) || LEGACY_SENSOR }];
    }

    // Series colour: a palette name, a raw CSS colour, or the next free slot.
    _colorFor(p, i) {
      const c = p && p.color;
      if (c && SERIES_COLORS[c]) return SERIES_COLORS[c];
      if (c && SAFE_COLOR.test(String(c).trim())) return String(c).trim();
      return SERIES_COLORS[SERIES_ORDER[i % SERIES_ORDER.length]];
    }

    _renderPeople(people, h, overlay) {
      const showName = this._config.show_name !== false;
      const showAvatar = this._config.show_avatar !== false;
      // Keep the chip usable even when names and pictures are both off.
      const showText = showName || !showAvatar;
      const sig = people
        .map((p, i) => {
          const inf = this._personInfo(p, h);
          return `${p.entity}|${inf.name}|${inf.pic}|${overlay ? this._colorFor(p, i) : ""}|${showName}|${showAvatar}`;
        })
        .join(";");
      if (sig !== this._peopleSig) {
        this._peopleSig = sig;
        this._el.people.textContent = "";
        people.forEach((p, i) => {
          const inf = this._personInfo(p, h);
          const b = document.createElement("button");
          b.className = "chip";
          b.dataset.entity = p.entity;
          b.classList.toggle("icon", !showText);
          b.setAttribute("aria-label", inf.name);
          if (overlay) {
            const dot = document.createElement("span");
            dot.className = "dot";
            dot.style.background = this._colorFor(p, i);
            b.appendChild(dot);
          }
          if (showAvatar) b.appendChild(makeAvatar(28, inf.name, inf.pic));
          // Keep the chip usable even when names and pictures are both off.
          if (showText) {
            const nm = document.createElement("span");
            nm.textContent = inf.name;
            b.appendChild(nm);
          }
          this._el.people.appendChild(b);
        });
      }
      const selected = this._selected;
      this._el.people.querySelectorAll("button").forEach((b) => {
        const isSelected = b.dataset.entity === selected;
        b.classList.toggle("on", isSelected);
        // Only a shared chart has a "nobody selected" state; elsewhere the
        // chips are plain navigation, so unselected chips stay full strength.
        b.classList.toggle("off", overlay && !!selected && !isSelected);
        b.title = overlay
          ? isSelected ? "Tap again to stop adding a weigh-in" : "Tap to highlight and log for this person"
          : isSelected ? "" : "Show this person";
      });
    }

    // Name, linked Home Assistant person and their picture, for the selector/header.
    _personInfo(p, h) {
      const st = h.states[p.entity];
      const a = (st && st.attributes) || {};
      const pe = a.person_entity ? h.states[a.person_entity] : null;
      return {
        name: this._personName(p, h),
        pic: (pe && pe.attributes.entity_picture) || "",
        linked: !!a.person_entity,
      };
    }

    _personName(p, h) {
      const st = h.states[p.entity];
      return p.name || (st && st.attributes.person) || p.entity.replace(/^sensor\./, "");
    }

    _selectPerson(entity) {
      if (this._overlay) {
        // Tap the selected person again to clear it and hide the entry form.
        this._selected = this._selected === entity ? undefined : entity;
      } else {
        if (entity === this._selected) return;
        this._selected = entity;
      }
      try {
        if (this._selected) window.localStorage.setItem(this._personKey(), this._selected);
        else window.localStorage.removeItem(this._personKey());
      } catch (e) { /* ignore */ }
      // Start the form afresh for the newly selected person.
      this._prefilled = false;
      this._dateTouched = false;
      this._unit = undefined;
      [this._el.kg, this._el.st, this._el.lb, this._el.lbonly].forEach((inp) => { inp.value = ""; });
      this._status("");
      this._key = "";
      this._update();
    }

    setConfig(config) {
      this._config = { ...DEFAULTS, ...(config || {}) };
      let idx = RANGES.findIndex((r) => r.days === Number(this._config.days));
      // Old configs used a 90-day window; that is now the 3-month chip.
      if (idx < 0 && Number(this._config.days) === 90) idx = 1;
      if (idx < 0) idx = 1;
      try {
        const saved = window.localStorage.getItem(this._rangeKey());
        if (saved !== null && RANGES[Number(saved)]) idx = Number(saved);
      } catch (e) { /* ignore */ }
      this._rangeIdx = idx;
      this._selected = undefined;
      try { this._selected = window.localStorage.getItem(this._personKey()) || undefined; } catch (e) { /* ignore */ }
      this._key = "";
      if (this._built) this._update();
    }

    set hass(hass) {
      this._hass = hass;
      if (!this._config) return;
      if (!this._built) this._build();
      this._update();
    }

    getCardSize() { return 9; }
    getGridOptions() { return { columns: 12, min_columns: 6 }; }
    static getConfigElement() { return document.createElement("weight-tracker-card-editor"); }
    static getStubConfig(hass) {
      const ids = hass ? findSensors(hass) : [];
      if (ids.length > 1) return { entities: "all" };
      return ids.length ? { entity: ids[0] } : {};
    }

    connectedCallback() {
      if (this._built && this._ro) this._ro.observe(this._el.chart);
    }
    disconnectedCallback() {
      if (this._ro) this._ro.disconnect();
    }

    // ---------- build ----------

    _build() {
      this._built = true;
      this.shadowRoot.innerHTML = `
        <style>${CSS}</style>
        <ha-card>
          <div class="hdr">
            <div class="who" id="who"><span id="whoav"></span><div class="title" id="title"></div></div>
            <div class="people" id="people" hidden></div>
            <div class="seg" id="seg">
              <button data-u="kg">kg</button>
              <button data-u="lb">lb</button>
              <button data-u="st_lb">st &middot; lb</button>
            </div>
          </div>
          <div class="msg" id="msg" hidden></div>
          <div id="main">
            <div class="pvals" id="pvals" hidden></div>
            <div class="headline" id="headline"><span class="big" id="cur">&ndash;</span><span class="sub" id="asof"></span></div>
            <div class="stats" id="stats">
              <div class="stat"><div class="lab">7 days</div><div class="val" id="s7">&ndash;</div></div>
              <div class="stat"><div class="lab">30 days</div><div class="val" id="s30">&ndash;</div></div>
              <div class="stat"><div class="lab">Since start</div><div class="val" id="sall">&ndash;</div></div>
            </div>
            <div class="chart-hdr">
              <div class="readout" id="readout"></div>
              <div class="chips" id="chips"></div>
            </div>
            <div class="chart" id="chart"></div>
            <div class="form" id="form">
              <label class="f"><span>Date</span><input type="date" id="date"></label>
              <label class="f" id="fkg"><span>Weight</span>
                <span class="in"><input type="number" id="kg" step="0.1" min="20" max="400" inputmode="decimal"> kg</span>
              </label>
              <label class="f" id="flb" hidden><span>Weight</span>
                <span class="in"><input type="number" id="lbonly" step="0.1" min="44" max="880" inputmode="decimal"> lb</span>
              </label>
              <div class="f" id="fimp" hidden><span>Weight</span>
                <span class="in">
                  <input type="number" id="st" step="1" min="0" inputmode="numeric"> st
                  <input type="number" id="lb" step="0.1" min="0" max="13.9" inputmode="decimal"> lb
                </span>
              </div>
              <button class="save" id="save">Save</button>
            </div>
            <div class="hint" id="hint"></div>
            <div class="scale" id="scale" hidden></div>
            <div class="status" id="status" role="status"></div>
            <details id="hist"><summary>Recent entries</summary><div id="list"></div></details>
          </div>
        </ha-card>`;
      const $ = (id) => this.shadowRoot.getElementById(id);
      this._el = {
        title: $("title"), who: $("who"), whoav: $("whoav"), people: $("people"), scale: $("scale"), seg: $("seg"), msg: $("msg"), main: $("main"),
        headline: $("headline"), stats: $("stats"), pvals: $("pvals"),
        cur: $("cur"), asof: $("asof"), s7: $("s7"), s30: $("s30"), sall: $("sall"),
        readout: $("readout"), chips: $("chips"), chart: $("chart"), form: $("form"),
        date: $("date"), kg: $("kg"), st: $("st"), lb: $("lb"), lbonly: $("lbonly"),
        fkg: $("fkg"), flb: $("flb"), fimp: $("fimp"), save: $("save"), hint: $("hint"),
        status: $("status"), hist: $("hist"), list: $("list"),
      };
      RANGES.forEach((r, i) => {
        const b = document.createElement("button");
        b.textContent = r.chip;
        b.dataset.i = String(i);
        this._el.chips.appendChild(b);
      });

      this._el.people.addEventListener("click", (ev) => {
        const b = ev.target.closest("button[data-entity]");
        if (b) this._selectPerson(b.dataset.entity);
      });
      this._el.seg.addEventListener("click", (ev) => {
        const b = ev.target.closest("button[data-u]");
        if (!b || !this._hass) return;
        const unit = b.dataset.u;
        if (unit === this._unit) return;
        this._setUnit(unit);
      });
      this._el.chips.addEventListener("click", (ev) => {
        const b = ev.target.closest("button[data-i]");
        if (!b) return;
        this._rangeIdx = Number(b.dataset.i);
        try { window.localStorage.setItem(this._rangeKey(), String(this._rangeIdx)); } catch (e) { /* ignore */ }
        this._key = "";
        this._update();
      });
      this._el.save.addEventListener("click", () => this._save());
      [this._el.kg, this._el.lbonly, this._el.st, this._el.lb, this._el.date].forEach((inp) =>
        inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") this._save(); })
      );
      this._el.date.addEventListener("change", () => {
        this._dateTouched = true;
        this._updateHint();
      });
      this._el.list.addEventListener("click", (ev) => this._onListClick(ev));

      const chart = this._el.chart;
      chart.addEventListener("pointermove", (ev) => this._pointer(ev));
      chart.addEventListener("pointerdown", (ev) => this._pointer(ev));
      chart.addEventListener("pointerleave", (ev) => {
        if (ev.pointerType === "mouse") this._clearPoint();
      });

      if (typeof ResizeObserver !== "undefined") {
        this._ro = new ResizeObserver(() => {
          cancelAnimationFrame(this._raf);
          this._raf = requestAnimationFrame(() => this._update());
        });
        this._ro.observe(chart);
      }
    }

    // ---------- helpers ----------

    _today() {
      try {
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: this._hass.config.time_zone,
          year: "numeric", month: "2-digit", day: "2-digit",
        }).format(new Date());
      } catch (e) {
        const n = new Date();
        const p = (x) => String(x).padStart(2, "0");
        return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
      }
    }

    _locale() {
      return (this._hass && this._hass.locale && this._hass.locale.language) || undefined;
    }

    _fmtDay(ms, opts) {
      return new Intl.DateTimeFormat(this._locale(), { timeZone: "UTC", ...opts }).format(new Date(ms));
    }

    // Compact numeric date for the chart readout: 29/11/26, following the
    // Home Assistant date preference and the locale's order and separator.
    _shortDate(ms) {
      const opts = { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "2-digit" };
      try {
        const fmt = new Intl.DateTimeFormat(this._locale(), opts);
        const pref = String((this._hass && this._hass.locale && this._hass.locale.date_format) || "").toUpperCase();
        if (pref !== "DMY" && pref !== "MDY" && pref !== "YMD") return fmt.format(new Date(ms));
        const parts = fmt.formatToParts(new Date(ms));
        const val = (t) => (parts.find((p) => p.type === t) || {}).value || "";
        const sep = (parts.find((p) => p.type === "literal") || {}).value || "/";
        const order = pref === "DMY"
          ? ["day", "month", "year"]
          : pref === "MDY" ? ["month", "day", "year"] : ["year", "month", "day"];
        return order.map(val).join(sep);
      } catch (e) {
        return isoOf(ms);
      }
    }

    _renderUnitInputs(unit) {
      this._el.fkg.hidden = unit !== UNIT_KG;
      this._el.flb.hidden = unit !== UNIT_LB;
      this._el.fimp.hidden = unit !== UNIT_ST;
      this._el.seg.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("on", b.dataset.u === unit));
    }

    _setWeightInputs(kg, unit) {
      if (unit === UNIT_LB) {
        this._el.lbonly.value = (kg * LB_PER_KG).toFixed(1);
      } else if (unit === UNIT_ST) {
        const t = toLb10(kg);
        this._el.st.value = String(Math.floor(t / 140));
        this._el.lb.value = ((t % 140) / 10).toFixed(1);
      } else {
        this._el.kg.value = (Math.round(kg * 10) / 10).toFixed(1);
      }
    }

    // What the form currently says, in kg, for carrying values across a unit
    // switch. NaN when the active unit's fields are empty.
    _readInputKg(unit) {
      if (unit === UNIT_LB) {
        const lb = parseFloat(this._el.lbonly.value);
        return Number.isFinite(lb) ? lb * KG_PER_LB : NaN;
      }
      if (unit === UNIT_ST) {
        const s = parseFloat(this._el.st.value), l = parseFloat(this._el.lb.value || "0");
        if (!Number.isFinite(s)) return NaN;
        return (s * 14 + (Number.isFinite(l) ? l : 0)) * KG_PER_LB;
      }
      const kg = parseFloat(this._el.kg.value);
      return Number.isFinite(kg) ? kg : NaN;
    }

    _setUnit(unit) {
      // The stored preference lives in the integration, not the switch, so lb
      // works too. Older backends fall back to the imperial switch.
      this._hass
        .callService(DOMAIN, "set_unit", { unit }, { entity_id: this._entityId || this._unitEntity })
        .catch(() =>
          this._hass.callService("switch", unit === UNIT_KG ? "turn_off" : "turn_on", {
            entity_id: this._switchId,
          })
        );
    }

    _status(text, isErr) {
      const s = this._el.status;
      s.textContent = text;
      s.className = `status ${text ? (isErr ? "err" : "ok") : ""}`;
      clearTimeout(this._statusTimer);
      if (text) this._statusTimer = setTimeout(() => this._status(""), isErr ? 8000 : 3500);
    }

    _updateHint() {
      if (!this._el.form || this._el.form.hidden) {
        this._el.hint.textContent = "Tap a person above to add a weigh-in.";
        return;
      }
      const d = this._el.date.value;
      const e = this._entries.find((x) => x[0] === d);
      this._el.hint.textContent = e
        ? `Saving will replace the entry for this date (${fmtWeight(e[1], this._unit)}).`
        : "";
    }

    // ---------- update ----------

    _unitOf(st, sw) {
      const u = st && st.attributes && st.attributes.unit;
      if (u === UNIT_KG || u === UNIT_LB || u === UNIT_ST) return u;
      return sw && sw.state === "on" ? UNIT_ST : UNIT_KG;
    }

    _update() {
      const h = this._hass, c = this._config;
      if (!h || !c || !this._built) return;
      const people = this._people(h);
      const joint = people.length > 1;
      const overlay = !!c.overlay && joint;
      // A shared chart can have nobody selected: all lines stay visible, but
      // the entry form is hidden so a weigh-in cannot go to the wrong person.
      if (!joint) {
        this._selected = people[0].entity;
      } else if (overlay) {
        if (this._selected && !people.some((p) => p.entity === this._selected)) {
          this._selected = undefined;
        }
      } else if (!people.some((p) => p.entity === this._selected)) {
        this._selected = people[0].entity;
      }
      const formEntity = joint ? this._selected : people[0].entity;
      // Without a selection the first person still supplies the unit/scale.
      const entityId = formEntity || people[0].entity;
      const st = h.states[entityId];
      const switchId = (!joint && c.imperial_switch) || (st && st.attributes.imperial_switch) || LEGACY_SWITCH;
      const sw = h.states[switchId];
      const unit = this._unitOf(st, sw);
      const showName = c.show_name !== false;
      const showAvatar = c.show_avatar !== false;
      const width = this._el.chart.clientWidth;
      const peopleSig = people
        .map((p, i) => { const inf = this._personInfo(p, h); return `${p.entity}|${inf.name}|${inf.pic}|${overlay ? this._colorFor(p, i) : ""}`; })
        .join(",");
      const key = [
        entityId, switchId, st ? st.last_updated : "none", unit, this._rangeIdx, width,
        c.title || "", peopleSig, overlay,
        showName, showAvatar, c.show_stats, c.show_unit_toggle, c.show_entries,
      ].join("|");
      if (key === this._key) return;
      this._key = key;
      this._entityId = formEntity;
      this._unitEntity = entityId;
      this._switchId = switchId;
      this._overlay = overlay;

      // A title is only shown when it is entered by hand; for a multi-person
      // card the person chips are the header. On a single-person card the
      // name is the title unless the name display is switched off.
      const info = this._personInfo(people.find((x) => x.entity === entityId) || people[0], h);
      const title = c.title || (joint ? "" : (st && st.attributes.person) || "Weight");
      const titleVisible = !!title && (joint || showName);
      this._el.title.textContent = title;
      this._el.title.hidden = !titleVisible;
      this._el.whoav.textContent = "";
      const headerAvatar = !joint && showAvatar && info.linked;
      if (headerAvatar) this._el.whoav.appendChild(makeAvatar(32, info.name, info.pic));
      this._el.who.hidden = !titleVisible && !headerAvatar;
      this._el.who.classList.toggle("full", joint && titleVisible);
      this._el.people.hidden = !joint;
      if (joint) this._renderPeople(people, h, overlay);
      this._el.seg.hidden = c.show_unit_toggle === false;
      this._el.hist.hidden = c.show_entries === false || (overlay && !formEntity);
      this._el.headline.hidden = overlay;
      this._el.stats.hidden = overlay || c.show_stats === false;
      this._el.pvals.hidden = !overlay;
      this._el.form.hidden = joint && !formEntity;

      if (!st || st.state === "unavailable") {
        this._el.main.hidden = true;
        this._el.msg.hidden = false;
        this._el.msg.textContent = st
          ? "Simple Weight Tracker is unavailable."
          : `Entity ${entityId} not found. Is the Simple Weight Tracker integration set up?`;
        return;
      }
      this._el.main.hidden = false;
      this._el.msg.hidden = true;

      const raw = Array.isArray(st.attributes.entries) ? st.attributes.entries : [];
      const entries = raw
        .map((e) => [String(e[0]), Number(e[1])])
        .filter((e) => Number.isFinite(e[1]))
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      this._entries = entries;

      // Unit changed (locally or from another client): carry the typed weight.
      if (this._unit !== undefined && this._unit !== unit) {
        const kg = this._readInputKg(this._unit);
        if (Number.isFinite(kg)) this._setWeightInputs(kg, unit);
      }
      this._unit = unit;
      this._renderUnitInputs(unit);

      const today = this._today();
      this._el.date.max = today;
      if (!this._dateTouched) this._el.date.value = today;
      if (!this._prefilled && entries.length) {
        this._setWeightInputs(entries[entries.length - 1][1], unit);
        this._prefilled = true;
      }

      this._el.chips.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("on", Number(b.dataset.i) === this._rangeIdx));

      const scaleId = st.attributes.scale_entity;
      this._el.scale.hidden = !scaleId || c.show_scale_note === false;
      if (scaleId) {
        const sc = h.states[scaleId];
        const nm = (sc && sc.attributes.friendly_name) || scaleId;
        this._el.scale.textContent = `\u2696 Weigh-ins from ${nm} are logged automatically.`;
      }

      const series = this._seriesFor(people, h, entries, entityId);
      if (overlay) this._renderPvals(series, unit);
      else this._renderStats(entries, unit, today);
      this._renderChart(series, unit, today);
      if (!overlay || formEntity) this._renderList(entries, unit);
      this._updateHint();
    }

    _seriesFor(people, h, selectedEntries, entityId) {
      if (!this._overlay) {
        return [{ entity: entityId, name: "", color: "var(--primary-color)", entries: selectedEntries, active: true }];
      }
      const anySelected = !!this._selected;
      return people.map((p, i) => {
        const s = h.states[p.entity];
        const raw = s && Array.isArray(s.attributes.entries) ? s.attributes.entries : [];
        const entries = raw
          .map((e) => [String(e[0]), Number(e[1])])
          .filter((e) => Number.isFinite(e[1]))
          .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        return {
          entity: p.entity,
          name: this._personName(p, h),
          color: this._colorFor(p, i),
          entries,
          active: !anySelected || p.entity === this._selected,
        };
      });
    }

    // Overlay mode replaces the headline with one row per person.
    _renderPvals(series, unit) {
      const el = this._el.pvals;
      el.textContent = "";
      series.forEach((s) => {
        const row = document.createElement("div");
        row.className = "pval";
        row.classList.toggle("sel", !!s.active);
        row.classList.toggle("muted", s.active === false);
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = s.color;
        const n = document.createElement("span");
        n.className = "n";
        n.textContent = s.name;
        const v = document.createElement("span");
        v.className = "v";
        const d = document.createElement("span");
        d.className = "d";
        if (!s.entries.length) {
          v.textContent = "\u2013";
        } else {
          const latest = s.entries[s.entries.length - 1][1];
          v.textContent = fmtWeight(latest, unit);
          d.textContent = s.entries.length > 1 ? fmtDelta(latest - s.entries[0][1], unit) : "";
        }
        row.append(dot, n, v, d);
        el.appendChild(row);
      });
    }

    _renderStats(entries, unit, today) {
      const E = this._el;
      if (!entries.length) {
        E.cur.textContent = "\u2013";
        E.asof.textContent = "No entries yet \u2013 add your first weight below";
        E.s7.textContent = E.s30.textContent = E.sall.textContent = "\u2013";
        return;
      }
      const [lastDate, cur] = entries[entries.length - 1];
      const t = dayMs(today);
      E.cur.textContent = fmtWeight(cur, unit);
      const age = Math.round((t - dayMs(lastDate)) / DAY);
      E.asof.textContent = age === 0 ? "today" : age === 1 ? "yesterday"
        : this._fmtDay(dayMs(lastDate), { day: "numeric", month: "short", year: "numeric" });
      const delta = (v) => (v === null ? "\u2013" : fmtDelta(cur - v, unit));
      E.s7.textContent = delta(valueOnOrBefore(entries, t - 7 * DAY));
      E.s30.textContent = delta(valueOnOrBefore(entries, t - 30 * DAY));
      E.sall.textContent = entries.length > 1 ? fmtDelta(cur - entries[0][1], unit) : "\u2013";
    }

    _renderChart(series, unit, today) {
      const el = this._el.chart;
      const range = RANGES[this._rangeIdx];
      const end0 = dayMs(today);
      // Every line is always drawn; selecting a person only highlights theirs.
      const drawn = series.filter((s) => s.entries.length);
      const anyEntries = series.some((s) => s.entries.length);
      const all = drawn.flatMap((s) => s.entries);
      let start, end = end0;
      if (range.days) start = end0 - range.days * DAY;
      else {
        // "All" spans every person's history, not just the first and last line.
        const times = all.map((e) => dayMs(e[0]));
        start = times.length ? Math.min(...times) : end0 - 30 * DAY;
        if (times.length) end = Math.max(end0, Math.max(...times));
      }
      if (end - start < 7 * DAY) start = end - 7 * DAY;

      const toV = (kg) => (unit === UNIT_KG ? kg : kg * LB_PER_KG);
      const seriesPts = drawn
        .map((s) => ({
          ...s,
          pts: s.entries
            .map(([d, kg]) => ({ date: d, t: dayMs(d), kg, v: toV(kg) }))
            .filter((p) => p.t >= start && p.t <= end),
        }))
        .filter((s) => s.pts.length);

      this._geom = null;
      if (!seriesPts.length) {
        const msg = anyEntries ? "No entries in this range" : "Your graph will appear here";
        el.innerHTML = `<div class="msg">${msg}</div>`;
        this._readoutDefault = "";
        this._el.readout.textContent = "";
        return;
      }

      const multi = seriesPts.length > 1;
      let min = Math.min(...seriesPts.flatMap((s) => s.pts.map((p) => p.v)));
      let max = Math.max(...seriesPts.flatMap((s) => s.pts.map((p) => p.v)));
      const minSpan = unit === UNIT_KG ? 1 : 2;
      if (max - min < minSpan) {
        const mid = (min + max) / 2;
        min = mid - minSpan / 2;
        max = mid + minSpan / 2;
      }
      const pad = (max - min) * 0.08;
      const steps = unit === UNIT_ST
        ? [0.5, 1, 2, 7, 14, 28, 56, 112]
        : unit === UNIT_LB ? [0.5, 1, 2, 5, 10, 20, 50, 100] : null;
      const { ticks, lo, hi, step } = niceTicks(min - pad, max + pad, 4, steps);

      const tickLabel = (v) => {
        if (unit !== UNIT_ST) return step < 1 ? v.toFixed(1) : String(Math.round(v));
        const t10 = Math.round(v * 10);
        const lb = (t10 % 140) / 10;
        const stn = Math.floor(t10 / 140);
        if (lb === 0) return `${stn} st`;
        return `${stn} st ${step < 1 ? lb.toFixed(1) : Math.round(lb)} lb`;
      };
      const labels = ticks.map(tickLabel);

      const W = Math.max(260, el.clientWidth || 340);
      const H = 210;
      const top = 10, bottom = 26, right = 12;
      const left = Math.ceil(Math.max(...labels.map((l) => l.length)) * 6.6) + 14;
      const pw = W - left - right, ph = H - top - bottom;
      const X = (t) => left + ((t - start) / (end - start)) * pw;
      const Y = (v) => top + ((hi - v) / (hi - lo)) * ph;
      seriesPts.forEach((s) => s.pts.forEach((p) => { p.x = X(p.t); p.y = Y(p.v); }));

      const grid = ticks.map((v, i) => {
        const y = Y(v).toFixed(1);
        return `<line x1="${left}" x2="${W - right}" y1="${y}" y2="${y}" stroke="var(--divider-color)" stroke-dasharray="3 4"/>` +
          `<text x="${left - 8}" y="${(+y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--secondary-text-color)">${labels[i]}</text>`;
      }).join("");

      const long = end - start > 400 * DAY;
      const n = Math.max(2, Math.min(6, Math.floor(pw / 80)));
      let xl = "";
      for (let i = 0; i < n; i++) {
        const t = start + ((end - start) * i) / (n - 1);
        const label = this._fmtDay(t, long ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" });
        const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
        xl += `<text x="${X(t).toFixed(1)}" y="${H - 6}" text-anchor="${anchor}" font-size="11" fill="var(--secondary-text-color)">${label}</text>`;
      }

      const base = (top + ph).toFixed(1);
      const focused = seriesPts.some((s) => s.active === false);
      const paths = seriesPts.map((s) => {
        const color = escAttr(s.color || "var(--primary-color)");
        const isActive = !focused || s.active;
        const opacity = isActive ? 1 : 0.25;
        const line = s.pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
        const area = multi
          ? ""
          : `<path d="${line} L${s.pts[s.pts.length - 1].x.toFixed(1)} ${base} L${s.pts[0].x.toFixed(1)} ${base} Z" fill="url(#wtg)" stroke="none"/>`;
        const dots = s.pts.length <= 35
          ? s.pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="var(--card-background-color, #fff)" stroke="${color}" stroke-width="2" opacity="${opacity}"/>`).join("")
          : "";
        const last = s.pts[s.pts.length - 1];
        return `${area}
          <path d="${line}" fill="none" stroke="${color}" stroke-width="${isActive ? (focused ? 3 : 2.5) : 1.75}" opacity="${opacity}" stroke-linejoin="round" stroke-linecap="round"/>
          ${dots}
          <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="${isActive ? 4.5 : 3.5}" fill="${color}" opacity="${opacity}"/>`;
      }).join("");

      const hdots = seriesPts.map((s, i) =>
        `<circle class="hdot" data-i="${i}" r="6" fill="${escAttr(s.color || "var(--primary-color)")}" stroke="var(--card-background-color, #fff)" stroke-width="2" visibility="hidden"/>`).join("");

      el.innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight over time">
          <defs><linearGradient id="wtg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style="stop-color:var(--primary-color)" stop-opacity="0.28"/>
            <stop offset="1" style="stop-color:var(--primary-color)" stop-opacity="0"/>
          </linearGradient></defs>
          ${grid}${xl}
          ${paths}
          <line id="guide" y1="${top}" y2="${top + ph}" stroke="var(--secondary-text-color)" stroke-dasharray="2 3" visibility="hidden"/>
          ${hdots}
        </svg>`;

      this._geom = { W, unit, multi, series: seriesPts, lo, hi, top, ph, X, Y };
      const nEntries = seriesPts.reduce((a, s) => a + s.pts.length, 0);
      this._readoutDefault = multi
        ? `${seriesPts.length} people \u00B7 ${range.text}`
        : `${nEntries} ${nEntries === 1 ? "entry" : "entries"} \u00B7 ${range.text}`;
      this._el.readout.textContent = this._readoutDefault;
    }

    _renderList(entries, unit) {
      const list = this._el.list;
      list.textContent = "";
      entries.slice(-14).reverse().forEach(([d, kg]) => {
        const row = document.createElement("div");
        row.className = "row";
        row.dataset.date = d;
        row.dataset.kg = String(kg);
        const dd = document.createElement("span");
        dd.className = "d";
        dd.textContent = this._fmtDay(dayMs(d), { weekday: "short", day: "numeric", month: "short", year: "numeric" });
        const ww = document.createElement("span");
        ww.className = "w";
        ww.textContent = fmtWeight(kg, unit);
        const del = document.createElement("button");
        del.className = "del";
        del.title = "Delete entry";
        del.setAttribute("aria-label", "Delete entry");
        del.textContent = "\u2715";
        row.append(dd, ww, del);
        list.appendChild(row);
      });
      if (!entries.length) list.innerHTML = `<div class="sub" style="padding:6px 4px">Nothing logged yet.</div>`;
    }

    // ---------- interaction ----------

    _pointer(ev) {
      const g = this._geom;
      const svg = this._el.chart.querySelector("svg");
      if (!g || !svg) return;
      const r = svg.getBoundingClientRect();
      const x = (ev.clientX - r.left) * (g.W / (r.width || g.W));
      // Snap to the nearest weigh-in across every visible line.
      let best = null, bd = Infinity;
      g.series.forEach((s) => {
        s.pts.forEach((p) => {
          const d = Math.abs(p.x - x);
          if (d < bd) { bd = d; best = p; }
        });
      });
      if (!best) return;
      const guide = svg.querySelector("#guide");
      guide.setAttribute("x1", best.x.toFixed(1));
      guide.setAttribute("x2", best.x.toFixed(1));
      guide.setAttribute("visibility", "visible");
      // Each line reports the value it held on (or before) the hovered date.
      const parts = [];
      const dots = svg.querySelectorAll(".hdot");
      g.series.forEach((s, i) => {
        const dot = dots[i];
        let p = null;
        for (const q of s.pts) { if (q.t <= best.t) p = q; else break; }
        if (!p || !dot) { if (dot) dot.setAttribute("visibility", "hidden"); return; }
        dot.setAttribute("cx", p.x.toFixed(1));
        dot.setAttribute("cy", p.y.toFixed(1));
        dot.setAttribute("visibility", "visible");
        parts.push(g.multi ? `${s.name}: ${fmtWeight(p.kg, g.unit)}` : fmtWeight(p.kg, g.unit));
      });
      this._el.readout.textContent =
        `${this._shortDate(best.t)}${parts.length ? ` \u00B7 ${parts.join(" \u00B7 ")}` : ""}`;
    }

    _clearPoint() {
      const svg = this._el.chart.querySelector("svg");
      if (svg) {
        svg.querySelector("#guide")?.setAttribute("visibility", "hidden");
        svg.querySelectorAll(".hdot").forEach((d) => d.setAttribute("visibility", "hidden"));
      }
      this._el.readout.textContent = this._readoutDefault;
    }

    _onListClick(ev) {
      const row = ev.target.closest(".row");
      if (!row) return;
      const date = row.dataset.date;
      if (ev.target.closest(".del")) {
        if (!window.confirm(`Delete the entry for ${date}?`)) return;
        this._hass.callService(DOMAIN, "remove_entry", { date }, { entity_id: this._entityId })
          .then(() => this._status("Entry deleted"))
          .catch((e) => this._status((e && e.message) || "Could not delete", true));
        return;
      }
      // Tap a row to load it into the form for editing.
      this._el.date.value = date;
      this._dateTouched = true;
      this._setWeightInputs(Number(row.dataset.kg), this._unit);
      this._updateHint();
      const input = this._unit === UNIT_LB ? this._el.lbonly
        : this._unit === UNIT_ST ? this._el.st : this._el.kg;
      input.focus();
    }

    async _save() {
      if (!this._hass || !this._entityId || this._el.form.hidden || this._el.save.disabled) return;
      const date = this._el.date.value;
      if (!date) return this._status("Pick a date first", true);
      const data = { date };
      if (this._unit === UNIT_LB) {
        const lb = parseFloat(this._el.lbonly.value);
        if (!Number.isFinite(lb)) return this._status("Enter your weight in pounds", true);
        data.weight_lb = lb;
      } else if (this._unit === UNIT_ST) {
        const s = parseFloat(this._el.st.value);
        const l = parseFloat(this._el.lb.value || "0");
        if (!Number.isFinite(s)) return this._status("Enter your weight in stone", true);
        data.stone = s;
        data.pounds = Number.isFinite(l) ? l : 0;
      } else {
        const kg = parseFloat(this._el.kg.value);
        if (!Number.isFinite(kg)) return this._status("Enter your weight in kg", true);
        data.weight_kg = kg;
      }
      this._el.save.disabled = true;
      try {
        await this._hass.callService(DOMAIN, "add_entry", data, { entity_id: this._entityId });
        this._status("Saved \u2713");
        this._dateTouched = false;
        this._el.date.value = this._today();
      } catch (e) {
        this._status((e && e.message) || "Could not save", true);
      } finally {
        this._el.save.disabled = false;
        this._updateHint();
      }
    }
  }

  // ---------- visual editor ----------

  const EDITOR_CSS = `
    :host { display: block; }
    .row { margin: 0 0 18px; }
    label.t { display: block; font-size: .85rem; color: var(--secondary-text-color); margin-bottom: 6px; }
    input[type=text], select { width: 100%; font: inherit; font-size: 1rem; color: var(--primary-text-color);
      background: var(--secondary-background-color); border: 1px solid var(--divider-color); border-radius: 8px;
      padding: 10px; box-sizing: border-box; color-scheme: light dark; }
    .opt { display: flex; align-items: center; gap: 10px; padding: 7px 0; color: var(--primary-text-color); cursor: pointer; }
    .opt input { width: 18px; height: 18px; flex: none; }
    .opt small { color: var(--secondary-text-color); }
    .note { font-size: .8rem; color: var(--secondary-text-color); margin-top: 4px; }
    .colors { margin-top: 6px; }
    .color-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; color: var(--primary-text-color); font-size: .95rem; }
    .color-row .sw { width: 16px; height: 16px; border-radius: 50%; flex: none; }
    .color-row .nm { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .color-row select { width: auto; flex: none; padding: 6px 8px; }
    input[type=color] { width: 36px; height: 36px; padding: 2px; flex: none; box-sizing: border-box; border: 1px solid var(--divider-color);
      border-radius: 8px; background: var(--secondary-background-color); color-scheme: light dark; }
  `;

  class WeightTrackerCardEditor extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._config = {};
      this._hass = null;
      this._built = false;
      this._sig = null;
    }

    setConfig(config) {
      this._config = { ...(config || {}) };
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      this._render();
    }

    _list() {
      const c = this._config;
      if (Array.isArray(c.entities)) {
        return c.entities.map((e) => (typeof e === "string" ? { entity: e } : { ...e })).filter((e) => e.entity);
      }
      return c.entity ? [{ entity: c.entity }] : [];
    }

    _available() {
      const ids = this._hass ? findSensors(this._hass) : [];
      this._list().forEach((e) => { if (!ids.includes(e.entity)) ids.push(e.entity); });
      return ids;
    }

    _label(id) {
      const st = this._hass && this._hass.states[id];
      return (st && st.attributes && st.attributes.person) || id;
    }

    _render() {
      if (!this._built) {
        this._built = true;
        this.shadowRoot.innerHTML = `
          <style>${EDITOR_CSS}</style>
          <div class="row"><label class="t" for="title">Title (optional)</label>
            <input type="text" id="title"></div>
          <div class="row">
            <label class="t">Who this card shows</label>
            <label class="opt"><input type="checkbox" id="all"><span>Everyone <small>&ndash; one card with a person selector at the top</small></span></label>
            <div id="list"></div>
            <div class="note" id="note"></div>
          </div>
          <div class="row" id="overlayRow" hidden>
            <label class="opt"><input type="checkbox" id="overlay"><span>One shared chart <small>&ndash; everyone on the same graph, a colour per person</small></span></label>
            <div class="colors" id="colors"></div>
            <div class="note" id="overlayNote" hidden></div>
          </div>
          <div class="row">
            <label class="t">Show on the card</label>
            <label class="opt" id="nameRow"><input type="checkbox" id="show_name"><span>Name</span></label>
            <label class="opt"><input type="checkbox" id="show_avatar"><span>Profile picture</span></label>
            <label class="opt"><input type="checkbox" id="show_stats"><span>7-day and 30-day changes</span></label>
            <label class="opt"><input type="checkbox" id="show_unit_toggle"><span>kg / lb / stone switch</span></label>
            <label class="opt"><input type="checkbox" id="show_entries"><span>Recent entries list</span></label>
            <div class="note" id="displayNote" hidden></div>
          </div>
          <div class="row"><label class="t" for="days">Starting range</label>
            <select id="days">${RANGES.map((r) => `<option value="${r.days}">${r.text.replace(/^last /, "Last ").replace("all time", "All time")}</option>`).join("")}</select></div>`;
        const $ = (id) => this.shadowRoot.getElementById(id);
        this._el = {
          title: $("title"), all: $("all"), list: $("list"), note: $("note"), days: $("days"),
          overlayRow: $("overlayRow"), overlay: $("overlay"), colors: $("colors"), overlayNote: $("overlayNote"),
          nameRow: $("nameRow"), displayNote: $("displayNote"),
          show_name: $("show_name"), show_avatar: $("show_avatar"), show_stats: $("show_stats"),
          show_unit_toggle: $("show_unit_toggle"), show_entries: $("show_entries"),
        };
        this._el.title.addEventListener("input", () => this._emit({ title: this._el.title.value || undefined }));
        this._el.days.addEventListener("change", () => this._emit({ days: Number(this._el.days.value) }));
        this._el.all.addEventListener("change", () => {
          if (this._el.all.checked) this._emit({ entities: "all", entity: undefined });
          else this._emitWho(this._checked());
        });
        this._el.list.addEventListener("change", () => this._emitWho(this._checked()));
        this._el.overlay.addEventListener("change", () =>
          this._emit({ overlay: this._el.overlay.checked || undefined }));
        // Display toggles default to on, so only "off" is stored.
        ["show_name", "show_avatar", "show_stats", "show_unit_toggle", "show_entries"].forEach((key) =>
          this._el[key].addEventListener("change", () =>
            this._emit({ [key]: this._el[key].checked ? undefined : false })));
      }
      const ids = this._available();
      const sig = ids.map((id) => `${id}|${this._label(id)}`).join(";");
      if (sig !== this._sig) {
        this._sig = sig;
        this._el.list.textContent = "";
        ids.forEach((id) => {
          const l = document.createElement("label");
          l.className = "opt";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.dataset.entity = id;
          const sp = document.createElement("span");
          sp.textContent = this._label(id);
          const sm = document.createElement("small");
          sm.textContent = ` ${id}`;
          sp.appendChild(sm);
          l.append(cb, sp);
          this._el.list.appendChild(l);
        });
        if (!ids.length) this._el.list.innerHTML = `<div class="note">No weight sensors found yet.</div>`;
      }
      this._sync();
    }

    _checked() {
      return [...this._el.list.querySelectorAll("input[data-entity]")].filter((x) => x.checked).map((x) => x.dataset.entity);
    }

    _sync() {
      const c = this._config, E = this._el;
      const t = c.title || "";
      if (E.title.value !== t) E.title.value = t;
      const all = c.entities === "all";
      E.all.checked = all;
      const picked = new Set(this._list().map((e) => e.entity));
      E.list.hidden = all;
      E.list.querySelectorAll("input[data-entity]").forEach((cb) => { cb.checked = picked.has(cb.dataset.entity); });
      E.note.textContent = all ? "" : picked.size === 0
        ? "Nothing selected: the card shows the first person it finds."
        : picked.size === 1 ? "One person: a plain card without a selector."
        : c.overlay ? "One shared chart with a colour per person; tap a chip to highlight a line and log for that person."
        : "Several people: tap a person chip to switch whose chart and form are shown.";
      E.overlayRow.hidden = !all && picked.size < 2;
      E.overlay.checked = !!c.overlay;
      // On a card with several people the title is only shown when typed in,
      // so the name and picture toggles apply to the person chips instead.
      const joint = all || picked.size > 1;
      E.displayNote.hidden = !joint;
      if (joint) {
        E.displayNote.textContent = "On a card with several people, name and picture apply to the person chips. A title you type above is shown as the card header.";
      }
      E.show_name.checked = c.show_name !== false;
      E.show_avatar.checked = c.show_avatar !== false;
      E.show_stats.checked = c.show_stats !== false;
      E.show_unit_toggle.checked = c.show_unit_toggle !== false;
      E.show_entries.checked = c.show_entries !== false;
      this._renderColors();
      const days = String(c.days === undefined ? 91 : c.days);
      if (![...E.days.options].some((o) => o.value === days)) {
        const o = document.createElement("option");
        o.value = days;
        o.textContent = `${days} days`;
        E.days.appendChild(o);
      }
      if (E.days.value !== days) E.days.value = days;
    }

    // Colour rows only make sense for an explicit list in shared-chart mode.
    _renderColors() {
      const c = this._config, E = this._el;
      const on = !!c.overlay && c.entities !== "all" && this._list().length > 1;
      E.colors.hidden = !on;
      E.overlayNote.hidden = !(c.overlay && c.entities === "all");
      if (c.overlay && c.entities === "all") {
        E.overlayNote.textContent = "Colours are assigned automatically. Pick people individually to choose them.";
      }
      if (!on) {
        E.colors.textContent = "";
        this._colorSig = "";
        return;
      }
      const list = this._list();
      const sig = list.map((e) => `${e.entity}|${e.color || ""}`).join(";");
      if (sig === this._colorSig) return;
      this._colorSig = sig;
      E.colors.textContent = "";
      list.forEach((e, i) => {
        const color = SERIES_COLORS[e.color] || e.color || SERIES_COLORS[SERIES_ORDER[i % SERIES_ORDER.length]];
        const row = document.createElement("div");
        row.className = "color-row";
        const sw = document.createElement("span");
        sw.className = "sw";
        sw.style.background = color;
        const nm = document.createElement("span");
        nm.className = "nm";
        nm.textContent = this._label(e.entity);
        const sel = document.createElement("select");
        [["", "Auto"], ...SERIES_ORDER.map((k) => [k, k[0].toUpperCase() + k.slice(1)])].forEach(([v, txt]) => {
          const o = document.createElement("option");
          o.value = v;
          o.textContent = txt;
          sel.appendChild(o);
        });
        sel.value = SERIES_ORDER.includes(e.color) ? e.color : "";
        sel.addEventListener("change", () => this._setColor(e.entity, sel.value || undefined));
        const pick = document.createElement("input");
        pick.type = "color";
        pick.value = /^#[0-9a-f]{6}$/i.test(color) ? color : "#808080";
        pick.title = "Custom colour";
        pick.addEventListener("input", () => { sw.style.background = pick.value; });
        pick.addEventListener("change", () => this._setColor(e.entity, pick.value));
        row.append(sw, nm, sel, pick);
        E.colors.appendChild(row);
      });
    }

    _setColor(entity, color) {
      if (this._config.entities === "all") return;
      const list = this._list().map((e) => {
        if (e.entity !== entity) return e;
        const next = { ...e };
        if (color) next.color = color;
        else delete next.color;
        return next;
      });
      this._emit({ entities: list.map((e) => (e.name || e.color ? e : e.entity)) });
    }

    _emitWho(ids) {
      const existing = this._list();
      const objs = ids.map((id) => existing.find((e) => e.entity === id) || { entity: id });
      if (!objs.length) this._emit({ entity: undefined, entities: undefined });
      else if (objs.length === 1 && !objs[0].name && !objs[0].color) this._emit({ entity: objs[0].entity, entities: undefined });
      else this._emit({ entities: objs.map((o) => (o.name || o.color ? o : o.entity)), entity: undefined });
    }

    _emit(patch) {
      const cfg = { ...this._config };
      Object.entries(patch).forEach(([k, v]) => { if (v === undefined) delete cfg[k]; else cfg[k] = v; });
      this._config = cfg;
      this._sync();
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: cfg }, bubbles: true, composed: true }));
    }
  }

  if (!customElements.get("weight-tracker-card-editor")) {
    customElements.define("weight-tracker-card-editor", WeightTrackerCardEditor);
  }

  if (!customElements.get("weight-tracker-card")) {
    customElements.define("weight-tracker-card", WeightTrackerCard);
  }
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === "weight-tracker-card")) {
    window.customCards.push({
      type: "weight-tracker-card",
      name: "Simple Weight Tracker",
      description: "Log, chart and review weight in kg, pounds, or stone and pounds.",
      preview: false,
    });
  }
})();
