/* Weight Tracker card - bundled with the Weight Tracker integration. */
(() => {
  const LB_PER_KG = 2.20462262185;
  const KG_PER_LB = 0.45359237;
  const DAY = 86400000;
  const DOMAIN = "weight_tracker";
  const STORAGE_RANGE = "weight-tracker-card-range";
  const STORAGE_PERSON = "weight-tracker-card-person";
  const RANGES = [
    { chip: "30d", days: 30, text: "last 30 days" },
    { chip: "90d", days: 90, text: "last 90 days" },
    { chip: "6m", days: 182, text: "last 6 months" },
    { chip: "1y", days: 365, text: "last year" },
    { chip: "All", days: 0, text: "all time" },
  ];
  const LEGACY_SENSOR = "sensor.weight_tracker_weight";
  const LEGACY_SWITCH = "switch.weight_tracker_imperial_units";
  const DEFAULTS = { days: 90 };

  // A Weight Tracker sensor carries its history and unit switch as attributes.
  const findSensors = (hass) =>
    Object.keys(hass.states).filter((id) => {
      const a = hass.states[id].attributes;
      return id.startsWith("sensor.") && a && Array.isArray(a.entries) && "imperial_switch" in a;
    });

  const dayMs = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  const toLb10 = (kg) => Math.round(kg * LB_PER_KG * 10);

  function fmtWeight(kg, imp) {
    if (!imp) return `${kg.toFixed(1)} kg`;
    const t = toLb10(kg);
    return `${Math.floor(t / 140)} st ${((t % 140) / 10).toFixed(1)} lb`;
  }
  function fmtDelta(dkg, imp) {
    const v = imp ? dkg * LB_PER_KG : dkg;
    const r = Math.round(Math.abs(v) * 10) / 10;
    const unit = imp ? "lb" : "kg";
    if (r === 0) return `0.0 ${unit}`;
    return `${v < 0 ? "\u25BC" : "\u25B2"} ${r.toFixed(1)} ${unit}`;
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
    .scale { font-size: .8rem; color: var(--secondary-text-color); margin-top: 6px; }
    .seg { display: inline-flex; border: 1px solid var(--divider-color); border-radius: 999px; overflow: hidden; flex: none; margin-left: auto; }
    .seg button { border: 0; background: transparent; color: var(--secondary-text-color); padding: 5px 14px; font-size: .85rem; }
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
    .chips { display: flex; gap: 4px; }
    .chips button { border: 1px solid var(--divider-color); background: transparent; color: var(--secondary-text-color); border-radius: 999px; padding: 3px 11px; font-size: .8rem; }
    .chips button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
    .readout { font-size: .85rem; color: var(--secondary-text-color); min-height: 1.3em; }
    .chart { touch-action: pan-y; margin: 6px 0 16px; min-height: 120px; }
    .chart svg { display: block; width: 100%; height: auto; }
    .chart .msg { padding: 40px 8px; }
    .form { container-type: inline-size; display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; padding-top: 16px; border-top: 1px solid var(--divider-color); }
    .f { display: flex; flex-direction: column; gap: 4px; font-size: .75rem; color: var(--secondary-text-color); }
    .in { display: flex; align-items: center; gap: 6px; font-size: .9rem; }
    input { font: inherit; font-size: 1rem; color: var(--primary-text-color); background: var(--secondary-background-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 10px; min-width: 0; color-scheme: light dark; }
    input:focus { outline: 2px solid var(--primary-color); outline-offset: -1px; }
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
      this._imp = undefined;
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

    // Who this card can show: one person, or several (joint card with a selector).
    _people(h) {
      const c = this._config;
      let list = null;
      if (Array.isArray(c.entities)) {
        list = c.entities
          .map((e) => (typeof e === "string" ? { entity: e } : { entity: e.entity, name: e.name }))
          .filter((e) => e.entity);
      } else if (c.entities === "all") {
        list = findSensors(h).map((entity) => ({ entity }));
      }
      if (list && list.length) return list;
      return [{ entity: c.entity || (h.states[LEGACY_SENSOR] ? LEGACY_SENSOR : findSensors(h)[0]) || LEGACY_SENSOR }];
    }

    _renderPeople(people, h) {
      const sig = people.map((p) => { const i = this._personInfo(p, h); return `${p.entity}|${i.name}|${i.pic}`; }).join(";");
      if (sig !== this._peopleSig) {
        this._peopleSig = sig;
        this._el.people.textContent = "";
        people.forEach((p) => {
          const i = this._personInfo(p, h);
          const b = document.createElement("button");
          b.className = "chip";
          b.dataset.entity = p.entity;
          b.appendChild(makeAvatar(28, i.name, i.pic));
          const nm = document.createElement("span");
          nm.textContent = i.name;
          b.appendChild(nm);
          this._el.people.appendChild(b);
        });
      }
      this._el.people.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("on", b.dataset.entity === this._selected));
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
      if (entity === this._selected) return;
      this._selected = entity;
      try { window.localStorage.setItem(this._personKey(), entity); } catch (e) { /* ignore */ }
      // Start the form afresh for the newly selected person.
      this._prefilled = false;
      this._dateTouched = false;
      this._imp = undefined;
      this._el.kg.value = this._el.st.value = this._el.lb.value = "";
      this._status("");
      this._key = "";
      this._update();
    }

    setConfig(config) {
      this._config = { ...DEFAULTS, ...(config || {}) };
      let idx = RANGES.findIndex((r) => r.days === Number(this._config.days));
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
              <button data-u="imp">st &middot; lb</button>
            </div>
          </div>
          <div class="msg" id="msg" hidden></div>
          <div id="main">
            <div class="headline"><span class="big" id="cur">&ndash;</span><span class="sub" id="asof"></span></div>
            <div class="stats">
              <div class="stat"><div class="lab">7 days</div><div class="val" id="s7">&ndash;</div></div>
              <div class="stat"><div class="lab">30 days</div><div class="val" id="s30">&ndash;</div></div>
              <div class="stat"><div class="lab">Since start</div><div class="val" id="sall">&ndash;</div></div>
            </div>
            <div class="chart-hdr">
              <div class="readout" id="readout"></div>
              <div class="chips" id="chips"></div>
            </div>
            <div class="chart" id="chart"></div>
            <div class="form">
              <label class="f"><span>Date</span><input type="date" id="date"></label>
              <label class="f" id="fkg"><span>Weight</span>
                <span class="in"><input type="number" id="kg" step="0.1" min="20" max="400" inputmode="decimal"> kg</span>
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
        cur: $("cur"), asof: $("asof"), s7: $("s7"), s30: $("s30"), sall: $("sall"),
        readout: $("readout"), chips: $("chips"), chart: $("chart"),
        date: $("date"), kg: $("kg"), st: $("st"), lb: $("lb"),
        fkg: $("fkg"), fimp: $("fimp"), save: $("save"), hint: $("hint"),
        status: $("status"), list: $("list"),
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
        const wantImp = b.dataset.u === "imp";
        if (wantImp === this._imp) return;
        this._hass.callService("switch", wantImp ? "turn_on" : "turn_off", {
          entity_id: this._switchId,
        });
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
      [this._el.kg, this._el.st, this._el.lb, this._el.date].forEach((inp) =>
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

    _setWeightInputs(kg, imp) {
      if (imp) {
        const t = toLb10(kg);
        this._el.st.value = String(Math.floor(t / 140));
        this._el.lb.value = ((t % 140) / 10).toFixed(1);
      } else {
        this._el.kg.value = (Math.round(kg * 10) / 10).toFixed(1);
      }
    }

    _status(text, isErr) {
      const s = this._el.status;
      s.textContent = text;
      s.className = `status ${text ? (isErr ? "err" : "ok") : ""}`;
      clearTimeout(this._statusTimer);
      if (text) this._statusTimer = setTimeout(() => this._status(""), isErr ? 8000 : 3500);
    }

    _updateHint() {
      const d = this._el.date.value;
      const e = this._entries.find((x) => x[0] === d);
      this._el.hint.textContent = e
        ? `Saving will replace the entry for this date (${fmtWeight(e[1], this._imp)}).`
        : "";
    }

    // ---------- update ----------

    _update() {
      const h = this._hass, c = this._config;
      if (!h || !c || !this._built) return;
      const people = this._people(h);
      const joint = people.length > 1;
      if (!people.some((p) => p.entity === this._selected)) this._selected = people[0].entity;
      const entityId = joint ? this._selected : people[0].entity;
      const st = h.states[entityId];
      const switchId = (!joint && c.imperial_switch) || (st && st.attributes.imperial_switch) || LEGACY_SWITCH;
      const sw = h.states[switchId];
      const imp = sw ? sw.state === "on" : false;
      const width = this._el.chart.clientWidth;
      const peopleSig = people.map((p) => { const i = this._personInfo(p, h); return `${p.entity}|${i.name}|${i.pic}`; }).join(",");
      const key = [entityId, switchId, st ? st.last_updated : "none", imp, this._rangeIdx, width, c.title || "", peopleSig].join("|");
      if (key === this._key) return;
      this._key = key;
      this._entityId = entityId;
      this._switchId = switchId;
      const title = c.title || (joint ? "" : (st && st.attributes.person) || "Weight");
      this._el.title.textContent = title;
      this._el.title.hidden = !title;
      const info = this._personInfo(people.find((x) => x.entity === entityId) || people[0], h);
      this._el.whoav.textContent = "";
      const showAvatar = !joint && info.linked;
      if (showAvatar) this._el.whoav.appendChild(makeAvatar(32, info.name, info.pic));
      this._el.who.hidden = !title && !showAvatar;
      this._el.who.classList.toggle("full", joint && !!title);
      this._el.people.hidden = !joint;
      if (joint) this._renderPeople(people, h);

      if (!st || st.state === "unavailable") {
        this._el.main.hidden = true;
        this._el.msg.hidden = false;
        this._el.msg.textContent = st
          ? "Weight Tracker is unavailable."
          : `Entity ${entityId} not found. Is the Weight Tracker integration set up?`;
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

      // Unit switched: carry the typed weight across.
      if (this._imp !== undefined && this._imp !== imp) {
        if (imp) {
          const kg = parseFloat(this._el.kg.value);
          if (Number.isFinite(kg)) this._setWeightInputs(kg, true);
        } else {
          const s = parseFloat(this._el.st.value), l = parseFloat(this._el.lb.value || "0");
          if (Number.isFinite(s)) this._setWeightInputs((s * 14 + (Number.isFinite(l) ? l : 0)) * KG_PER_LB, false);
        }
      }
      this._imp = imp;

      const today = this._today();
      this._el.date.max = today;
      if (!this._dateTouched) this._el.date.value = today;
      if (!this._prefilled && entries.length) {
        this._setWeightInputs(entries[entries.length - 1][1], imp);
        this._prefilled = true;
      }

      this._el.seg.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("on", (b.dataset.u === "imp") === imp));
      this._el.chips.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("on", Number(b.dataset.i) === this._rangeIdx));
      this._el.fkg.hidden = imp;
      this._el.fimp.hidden = !imp;

      const scaleId = st.attributes.scale_entity;
      this._el.scale.hidden = !scaleId;
      if (scaleId) {
        const sc = h.states[scaleId];
        const nm = (sc && sc.attributes.friendly_name) || scaleId;
        this._el.scale.textContent = `\u2696 Weigh-ins from ${nm} are logged automatically.`;
      }

      this._renderStats(entries, imp, today);
      this._renderChart(entries, imp, today);
      this._renderList(entries, imp);
      this._updateHint();
    }

    _renderStats(entries, imp, today) {
      const E = this._el;
      if (!entries.length) {
        E.cur.textContent = "\u2013";
        E.asof.textContent = "No entries yet \u2013 add your first weight below";
        E.s7.textContent = E.s30.textContent = E.sall.textContent = "\u2013";
        return;
      }
      const [lastDate, cur] = entries[entries.length - 1];
      const t = dayMs(today);
      E.cur.textContent = fmtWeight(cur, imp);
      const age = Math.round((t - dayMs(lastDate)) / DAY);
      E.asof.textContent = age === 0 ? "today" : age === 1 ? "yesterday"
        : this._fmtDay(dayMs(lastDate), { day: "numeric", month: "short", year: "numeric" });
      const delta = (v) => (v === null ? "\u2013" : fmtDelta(cur - v, imp));
      E.s7.textContent = delta(valueOnOrBefore(entries, t - 7 * DAY));
      E.s30.textContent = delta(valueOnOrBefore(entries, t - 30 * DAY));
      E.sall.textContent = entries.length > 1 ? fmtDelta(cur - entries[0][1], imp) : "\u2013";
    }

    _renderChart(entries, imp, today) {
      const el = this._el.chart;
      const range = RANGES[this._rangeIdx];
      const end0 = dayMs(today);
      let start, end = end0;
      if (range.days) start = end0 - range.days * DAY;
      else {
        start = entries.length ? dayMs(entries[0][0]) : end0 - 30 * DAY;
        if (entries.length) end = Math.max(end0, dayMs(entries[entries.length - 1][0]));
      }
      if (end - start < 7 * DAY) start = end - 7 * DAY;

      const pts = entries
        .map(([d, kg]) => ({ date: d, t: dayMs(d), kg, v: imp ? kg * LB_PER_KG : kg }))
        .filter((p) => p.t >= start && p.t <= end);

      this._geom = null;
      if (!pts.length) {
        el.innerHTML = `<div class="msg">${entries.length ? "No entries in this range" : "Your graph will appear here"}</div>`;
        this._readoutDefault = "";
        this._el.readout.textContent = "";
        return;
      }

      let min = Math.min(...pts.map((p) => p.v));
      let max = Math.max(...pts.map((p) => p.v));
      const minSpan = imp ? 2 : 1;
      if (max - min < minSpan) {
        const mid = (min + max) / 2;
        min = mid - minSpan / 2;
        max = mid + minSpan / 2;
      }
      const pad = (max - min) * 0.08;
      const { ticks, lo, hi, step } = niceTicks(min - pad, max + pad, 4, imp ? [0.5, 1, 2, 7, 14, 28, 56, 112] : null);

      const tickLabel = (v) => {
        if (!imp) return step < 1 ? v.toFixed(1) : String(Math.round(v));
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
      pts.forEach((p) => { p.x = X(p.t); p.y = Y(p.v); });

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

      const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
      const base = (top + ph).toFixed(1);
      const area = `${line} L${pts[pts.length - 1].x.toFixed(1)} ${base} L${pts[0].x.toFixed(1)} ${base} Z`;
      const dots = pts.length <= 35
        ? pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="var(--card-background-color, #fff)" stroke="var(--primary-color)" stroke-width="2"/>`).join("")
        : "";
      const lastP = pts[pts.length - 1];

      el.innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight over time">
          <defs><linearGradient id="wtg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style="stop-color:var(--primary-color)" stop-opacity="0.28"/>
            <stop offset="1" style="stop-color:var(--primary-color)" stop-opacity="0"/>
          </linearGradient></defs>
          ${grid}${xl}
          <path d="${area}" fill="url(#wtg)" stroke="none"/>
          <path d="${line}" fill="none" stroke="var(--primary-color)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
          ${dots}
          <circle cx="${lastP.x.toFixed(1)}" cy="${lastP.y.toFixed(1)}" r="4.5" fill="var(--primary-color)"/>
          <line id="guide" y1="${top}" y2="${top + ph}" stroke="var(--secondary-text-color)" stroke-dasharray="2 3" visibility="hidden"/>
          <circle id="hdot" r="6" fill="var(--primary-color)" stroke="var(--card-background-color, #fff)" stroke-width="2" visibility="hidden"/>
        </svg>`;

      this._geom = { pts, W, imp };
      this._readoutDefault = `${pts.length} ${pts.length === 1 ? "entry" : "entries"} \u00B7 ${range.text}`;
      this._el.readout.textContent = this._readoutDefault;
    }

    _renderList(entries, imp) {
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
        ww.textContent = fmtWeight(kg, imp);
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
      let best = 0, bd = Infinity;
      g.pts.forEach((p, i) => {
        const d = Math.abs(p.x - x);
        if (d < bd) { bd = d; best = i; }
      });
      const p = g.pts[best];
      const guide = svg.querySelector("#guide"), dot = svg.querySelector("#hdot");
      guide.setAttribute("x1", p.x.toFixed(1));
      guide.setAttribute("x2", p.x.toFixed(1));
      guide.setAttribute("visibility", "visible");
      dot.setAttribute("cx", p.x.toFixed(1));
      dot.setAttribute("cy", p.y.toFixed(1));
      dot.setAttribute("visibility", "visible");
      this._el.readout.textContent =
        `${this._fmtDay(p.t, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} \u00B7 ${fmtWeight(p.kg, g.imp)}`;
    }

    _clearPoint() {
      const svg = this._el.chart.querySelector("svg");
      if (svg) {
        svg.querySelector("#guide")?.setAttribute("visibility", "hidden");
        svg.querySelector("#hdot")?.setAttribute("visibility", "hidden");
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
      this._setWeightInputs(Number(row.dataset.kg), this._imp);
      this._updateHint();
      (this._imp ? this._el.st : this._el.kg).focus();
    }

    async _save() {
      if (!this._hass || this._el.save.disabled) return;
      const date = this._el.date.value;
      if (!date) return this._status("Pick a date first", true);
      const data = { date };
      if (this._imp) {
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
            <input type="text" id="title" placeholder="Defaults to the person's name"></div>
          <div class="row">
            <label class="t">Who this card shows</label>
            <label class="opt"><input type="checkbox" id="all"><span>Everyone <small>&ndash; one card with a person selector at the top</small></span></label>
            <div id="list"></div>
            <div class="note" id="note"></div>
          </div>
          <div class="row"><label class="t" for="days">Starting range</label>
            <select id="days">${RANGES.map((r) => `<option value="${r.days}">${r.text.replace(/^last /, "Last ").replace("all time", "All time")}</option>`).join("")}</select></div>`;
        const $ = (id) => this.shadowRoot.getElementById(id);
        this._el = { title: $("title"), all: $("all"), list: $("list"), note: $("note"), days: $("days") };
        this._el.title.addEventListener("input", () => this._emit({ title: this._el.title.value || undefined }));
        this._el.days.addEventListener("change", () => this._emit({ days: Number(this._el.days.value) }));
        this._el.all.addEventListener("change", () => {
          if (this._el.all.checked) this._emit({ entities: "all", entity: undefined });
          else this._emitWho(this._checked());
        });
        this._el.list.addEventListener("change", () => this._emitWho(this._checked()));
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
        if (!ids.length) this._el.list.innerHTML = `<div class="note">No Weight Tracker people found yet.</div>`;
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
        : picked.size === 1 ? "One person: a plain card without a selector." : "Several people: a selector appears at the top.";
      const days = String(c.days === undefined ? 90 : c.days);
      if (![...E.days.options].some((o) => o.value === days)) {
        const o = document.createElement("option");
        o.value = days;
        o.textContent = `${days} days`;
        E.days.appendChild(o);
      }
      if (E.days.value !== days) E.days.value = days;
    }

    _emitWho(ids) {
      const existing = this._list();
      const objs = ids.map((id) => existing.find((e) => e.entity === id) || { entity: id });
      if (!objs.length) this._emit({ entity: undefined, entities: undefined });
      else if (objs.length === 1 && !objs[0].name) this._emit({ entity: objs[0].entity, entities: undefined });
      else this._emit({ entities: objs.map((o) => (o.name ? o : o.entity)), entity: undefined });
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
      name: "Weight Tracker",
      description: "Log, chart and review your weight in kg or stone & pounds.",
      preview: false,
    });
  }
})();
