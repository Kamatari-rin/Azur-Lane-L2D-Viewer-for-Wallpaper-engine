(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/viewer/profile-keys.json
  var profile_keys_default = {
    exact: [
      "qaModeEnabled",
      "oathMode",
      "showSubtitles",
      "viewerSkinRailCollapsed",
      "voiceVolume",
      "backgroundSize",
      "backgroundX",
      "backgroundY",
      "modelX",
      "modelY",
      "selectedCharacter",
      "selectedBg",
      "favoriteSkins",
      "manualQaReports",
      "dockDensity",
      "dockState",
      "desktopWindow"
    ],
    scoped: [
      "viewerDefaultSkin",
      "dockPortrait",
      "migratedShip",
      "spineAnimationEnabled",
      "dualFormMode",
      "modelSizePct",
      "modelOffsetX",
      "modelOffsetY"
    ],
    suffixMaxLength: 240,
    skinTransformKeyPattern: "skinTransform_aljp_[0-9]{1,32}_[0-9]{1,32}_(static|live2d|spine)"
  };

  // src/viewer/preferences.ts
  var exactKeys = new Set(profile_keys_default.exact);
  var scopedKeys = new Set(profile_keys_default.scoped);
  var transformKey = new RegExp("^" + profile_keys_default.skinTransformKeyPattern + "(?![\\s\\S])");
  function knownPreferenceKey(key) {
    if (exactKeys.has(key)) return true;
    if (transformKey.test(key)) return true;
    const split = key.indexOf("_");
    const suffix = key.slice(split + 1);
    return split > 0 && scopedKeys.has(key.slice(0, split)) && suffix.length > 0 && suffix.length <= profile_keys_default.suffixMaxLength && !/[^A-Za-z0-9_-]/.test(suffix);
  }
  var volatile = /* @__PURE__ */ new Map();
  var profile;
  var token;
  var changed = /* @__PURE__ */ new Map();
  var pending;
  var timer;
  var inFlight;
  var initializing = false;
  var reloadAfterWrite = false;
  var status = "";
  function report(message, issue = false) {
    status = message;
    const label = document.getElementById("profileStatus");
    if (label) label.textContent = message;
    const dockLabel = document.getElementById("dockProfileStatus");
    if (dockLabel) {
      dockLabel.textContent = issue ? message : "";
      dockLabel.hidden = !issue;
    }
  }
  var preferences = {
    getItem(key) {
      if (profile) return profile.preferences[key] ?? null;
      try {
        return localStorage.getItem(key);
      } catch {
        return volatile.get(key) ?? null;
      }
    },
    hasEntry(key) {
      return profile ? Object.hasOwn(profile.preferences, key) : this.getItem(key) !== null;
    },
    setItem(key, value) {
      this.write(key, String(value));
    },
    removeItem(key) {
      this.write(key, null);
    },
    write(key, value) {
      if (!knownPreferenceKey(key)) throw new Error("Unknown Viewer setting");
      if (profile) {
        if (this.hasEntry(key) && profile.preferences[key] === value) return;
        profile.preferences[key] = value;
        changed.set(key, value);
        report("Local profile \xB7 saving\u2026");
        clearTimeout(timer);
        timer = setTimeout(() => {
          void flush();
        }, 120);
      } else {
        try {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        } catch {
          if (value === null) volatile.delete(key);
          else volatile.set(key, value);
          report("Browser storage is unavailable. Changes last for this page.", true);
        }
      }
    }
  };
  var InvalidWrite = class extends Error {
  };
  async function request(write) {
    const body = write ?? { operation: "open" };
    const encoded = JSON.stringify(body);
    const response = await fetch("/api/viewer-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Viewer-Profile": write ? token : "open" },
      body: encoded,
      keepalive: new Blob([encoded]).size < 6e4,
      signal: AbortSignal.timeout(6e3)
    });
    if (!write && [404, 405, 501].includes(response.status)) return;
    if (response.status === 409) throw new Error("Profile changed elsewhere. Export unsaved settings, then reload to read the latest profile.");
    if (response.status === 400) throw new InvalidWrite("Invalid profile data. Review the settings before retrying.");
    if (!response.ok) throw new Error("Profile unavailable. Use Retry Saving when access returns.");
    const result = await response.json().catch(() => {
      throw new Error("Profile reply incomplete. Use Retry Saving to verify the result.");
    });
    if (!result.profile || result.profile.schemaVersion !== 1 || !write && !result.token) {
      throw new Error("Invalid profile reply. Use Retry Saving to verify the result.");
    }
    return result;
  }
  function makeWrite(operation, values) {
    return {
      operation,
      preferences: values,
      revision: profile.revision,
      requestId: crypto.randomUUID().replaceAll("-", "")
    };
  }
  function draftValues() {
    return { ...pending?.operation === "reset" ? {} : pending?.preferences, ...Object.fromEntries(changed) };
  }
  function flush() {
    clearTimeout(timer);
    if (!profile || !changed.size && !pending && !inFlight) return Promise.resolve(true);
    if (inFlight) return inFlight;
    inFlight = (async () => {
      while (pending || changed.size) {
        if (!pending) {
          pending = makeWrite("save", Object.fromEntries(changed));
          changed.clear();
        }
        const write = pending;
        try {
          const result = await request(write);
          profile = result.profile;
          pending = void 0;
          Object.assign(profile.preferences, Object.fromEntries(changed));
          if (write.operation === "import") {
            sessionStorageMessage("Import complete. Protected or invalid fields skipped: " + result.skipped + ".");
          }
          reloadAfterWrite || (reloadAfterWrite = write.operation !== "save" && !initializing);
        } catch (error) {
          if (error instanceof InvalidWrite) {
            if (write.operation === "save") changed = new Map(Object.entries(draftValues()));
            pending = void 0;
          }
          report(error instanceof Error && !(error instanceof TypeError) && error.name !== "TimeoutError" ? error.message : "Save not confirmed. Use Retry Saving to verify or finish the same request.", true);
          return false;
        }
      }
      report("Local profile \xB7 saved");
      if (reloadAfterWrite) location.reload();
      return true;
    })().finally(() => {
      inFlight = void 0;
    });
    return inFlight;
  }
  function hasFileProfile() {
    return profile !== void 0;
  }
  async function applyAndReload(operation, values) {
    if (pending && pending.operation !== "save") return;
    if (!await flush() || pending || changed.size) return;
    pending = makeWrite(operation, values);
    await flush();
  }
  function readLegacy() {
    const entries = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && knownPreferenceKey(key)) {
        const value = localStorage.getItem(key);
        if (value !== null) entries[key] = value;
      }
    }
    return entries;
  }
  function legacyCandidates() {
    if (!profile || profile.legacyImportBlocked) return {};
    try {
      return Object.fromEntries(Object.entries(readLegacy()).filter(([key]) => !preferences.hasEntry(key)));
    } catch {
      return {};
    }
  }
  async function offerBrowserImport() {
    const values = legacyCandidates();
    const count = Object.keys(values).length;
    if (count && confirm("Import " + count + " missing settings from this browser origin? The source will be kept.")) {
      await applyAndReload("import", values);
    }
  }
  function download(name, data) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.download = name;
    anchor.href = url;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  }
  function bindControls() {
    report(status);
    const click = (id, handler) => document.getElementById(id)?.addEventListener("click", () => {
      Promise.resolve().then(handler).catch((error) => report(error.message || "Profile command failed."));
    });
    click("profileExportLegacy", () => download("viewer-legacy.json", {
      schemaVersion: 1,
      source: location.protocol === "file:" ? "file" : location.origin,
      preferences: readLegacy()
    }));
    click("profileImportBrowser", async () => {
      if (!Object.keys(legacyCandidates()).length) {
        report("No eligible browser settings at this origin.");
        return;
      }
      await offerBrowserImport();
    });
    click("profileExport", async () => {
      if (!profile) throw new Error("Open the Viewer through run-local.bat to export a file profile.");
      const saved = await flush();
      download(saved ? "viewer-profile.json" : "viewer-unsaved-preferences.json", saved ? profile : {
        schemaVersion: 1,
        preferences: draftValues()
      });
    });
    click("profileRetry", async () => {
      await flush();
    });
    click("profileImport", () => document.getElementById("profileImportFile")?.click());
    const input = document.getElementById("profileImportFile");
    input?.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      try {
        if (!profile) throw new Error("Start the Python launcher to import a profile.");
        if (file.size > 2 * 1024 * 1024) throw new Error("Profile import exceeds 2 MiB.");
        const data = JSON.parse(await file.text());
        if (data?.schemaVersion !== 1 || !data.preferences || typeof data.preferences !== "object" || Array.isArray(data.preferences)) throw new Error("Invalid settings export.");
        const values = data.preferences;
        const skipped = Object.entries(values).filter(([key, value]) => profile.legacyImportBlocked || preferences.hasEntry(key) && preferences.getItem(key) !== value).length;
        if (!confirm("Import missing settings from this file? Protected or conflicting fields: " + skipped)) return;
        await applyAndReload("import", values);
      } catch (error) {
        report(error instanceof Error ? error.message : "Profile import failed.");
      }
    });
    click("centerModelAndBg", async () => {
      for (const key of ["modelX", "modelY", "backgroundX", "backgroundY"]) preferences.removeItem(key);
      if (await flush()) location.reload();
    });
    click("resetAllSettings", async () => {
      if (profile) {
        if (!confirm("Reset all Viewer settings in the file profile? A backup will be kept.")) return;
        await applyAndReload("reset", {});
        return;
      } else {
        for (const key of Object.keys(readLegacy())) preferences.removeItem(key);
      }
      location.reload();
    });
    window.addEventListener("pagehide", () => {
      void flush();
    });
    window.addEventListener("beforeunload", (event) => {
      if (pending || changed.size) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void flush();
    });
  }
  function sessionStorageMessage(value) {
    try {
      sessionStorage.setItem("viewerProfileMessage", value);
    } catch {
    }
  }
  async function initializePreferences(requireFileProfile = false) {
    status = "Browser settings \xB7 this origin only";
    if (location.protocol === "http:" && location.hostname === "127.0.0.1") {
      const dialog = document.getElementById("profileUnavailable");
      const retry = document.getElementById("profileOpenRetry");
      dialog.addEventListener("cancel", (event) => event.preventDefault());
      for (; ; ) {
        try {
          const result = await request();
          if ((requireFileProfile || dialog.open) && !result) throw new Error("Local profile endpoint unavailable");
          if (result) {
            profile = result.profile;
            token = result.token;
            status = result.recovered ? "Local profile recovered from the previous revision." : "Local file profile";
          }
          if (dialog.open) dialog.close();
          break;
        } catch {
          if (!dialog.open) dialog.showModal();
          retry.disabled = false;
          await new Promise((resolve) => retry.addEventListener("click", () => resolve(), { once: true }));
          retry.disabled = true;
        }
      }
      if (profile) {
        initializing = true;
        try {
          if (Object.keys(legacyCandidates()).length && !sessionStorage.getItem("viewerBrowserImportOffered")) {
            sessionStorage.setItem("viewerBrowserImportOffered", "1");
            await offerBrowserImport();
          }
          const message = sessionStorage.getItem("viewerProfileMessage");
          if (message && !pending) {
            status = message;
            sessionStorage.removeItem("viewerProfileMessage");
          }
        } catch {
        } finally {
          initializing = false;
        }
      }
    }
    bindControls();
  }

  // src/domain/dock-search.ts
  function normalizeDockText(text) {
    return text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  }
  function createDockSearch(ships) {
    const rows = ships.map(({ shipId: shipId2, names, skinIds }) => ({
      shipId: shipId2,
      names: [...new Set(names.map((name) => normalizeDockText(name ?? "")).filter(Boolean))],
      skinIds: new Set(skinIds)
    }));
    return (query) => {
      const term = normalizeDockText(query);
      const numeric = /^\d+$/.test(term);
      return rows.filter((row) => !term || (numeric ? row.shipId === term || row.skinIds.has(term) : row.names.some((name) => name.includes(term)))).map((row) => row.shipId);
    };
  }
  var rarityOptions = ["N", "R", "SR", "SSR", "UR", "PR", "DR", "Unknown"];
  function rarityLabel({ category, rarity }) {
    if (category === "Research") return rarity === 5 ? "PR" : rarity === 6 ? "DR" : "Unknown";
    return { 2: "N", 3: "R", 4: "SR", 5: "SSR", 6: "UR" }[rarity ?? 0] ?? "Unknown";
  }
  function facetValues(row, key) {
    if (key === "rarity") return [rarityLabel(row)];
    const value = row[key];
    if (typeof value === "boolean") return [value ? "Yes" : "No"];
    if (Array.isArray(value)) return value.length ? value : ["Unknown"];
    return [String(value ?? "Unknown")];
  }
  function createDockQuery(rows) {
    const search = createDockSearch(rows);
    const jp = new Intl.Collator("ja", { numeric: true });
    const en = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
    const indexed = rows.map((row, position) => ({ row, position }));
    let previous = "default";
    let reversed = false;
    let ordered = indexed;
    return (query) => {
      const { sort, descending } = query;
      if (previous !== sort || reversed !== descending) {
        previous = sort;
        reversed = descending;
        const direction = descending ? -1 : 1;
        ordered = indexed.slice().sort((a, b) => {
          if (sort === "default") return direction * (a.position - b.position);
          const x = sort === "id" ? Number(a.row.shipId) : a.row[sort];
          const y = sort === "id" ? Number(b.row.shipId) : b.row[sort];
          if (x == null || y == null) return Number(x == null) - Number(y == null);
          const delta = typeof x === "number" && typeof y === "number" ? x - y : (sort === "jp" ? jp : en).compare(String(x), String(y));
          return direction * delta || a.position - b.position;
        });
      }
      const matches = new Set(search(query.text));
      for (const { row } of ordered) {
        if (!matches.has(row.shipId)) continue;
        for (const [facet, choices] of query.filters) {
          if (choices.size && !facetValues(row, facet).some((value) => choices.has(value))) {
            matches.delete(row.shipId);
            break;
          }
        }
      }
      return { ordered, matches };
    };
  }

  // src/viewer/dock-search-data.json
  var dock_search_data_default = {
    "10000": { en: "Universal Bulin", skins: ["100000", "100001", "100002"] },
    "10001": { en: "Prototype Bulin MKII", skins: ["100010", "100011"] },
    "10002": { en: "Specialized Bulin Custom MKIII", skins: ["100020", "100021"] },
    "1010001": { en: "Neptune", skins: ["10100010"] },
    "1010002": { en: "Noire", skins: ["10100020"] },
    "1010003": { en: "Blanc", skins: ["10100030"] },
    "1010004": { en: "Vert", skins: ["10100040"] },
    "1010005": { en: "Purple Heart", skins: ["10100050", "10100051"] },
    "1010006": { en: "Black Heart", skins: ["10100060", "10100061"] },
    "1010007": { en: "White Heart", skins: ["10100070", "10100071"] },
    "1010008": { en: "Green Heart", skins: ["10100080", "10100081"] },
    "10102": { en: "Dewey", skins: ["101020", "101021", "101022"] },
    "10103": { en: "Cassin", skins: ["101030", "101031", "101039"] },
    "10104": { en: "Downes", skins: ["101040", "101041", "101049"] },
    "10105": { en: "Gridley", skins: ["101050", "101051"] },
    "10106": { en: "Craven", skins: ["101060", "101061"] },
    "10107": { en: "McCall", skins: ["101070"] },
    "10108": { en: "Maury", skins: ["101080", "101089"] },
    "10109": { en: "Fletcher", skins: ["101090"] },
    "10110": { en: "William D. Porter", skins: ["101100", "101101"] },
    "10111": { en: "Charles Ausburne", skins: ["101110", "101119"] },
    "10112": { en: "Thatcher", skins: ["101120"] },
    "10113": { en: "Aulick", skins: ["101130"] },
    "10114": { en: "Foote", skins: ["101140"] },
    "10115": { en: "Spence", skins: ["101150"] },
    "10116": { en: "Benson", skins: ["101160", "101161"] },
    "10117": { en: "Laffey", skins: ["101170", "101172", "101173", "101174", "101175", "101176", "101177", "101178", "101179", "131170", "131171", "131172"] },
    "10124": { en: "Sims", skins: ["101240", "101249"] },
    "10125": { en: "Hammann", skins: ["101250", "101251", "101252", "101253", "101254", "101255", "101259"] },
    "10126": { en: "Eldridge", skins: ["101260", "101261", "101262", "101263", "101264", "101265", "101266", "101267", "101268", "101269"] },
    "10127": { en: "Bailey", skins: ["101270", "101271", "101272", "101279"] },
    "10129": { en: "Radford", skins: ["101290", "101291"] },
    "10130": { en: "Jenkins", skins: ["101300", "101301"] },
    "10131": { en: "Nicholas", skins: ["101310", "101311", "101312", "101313", "101314", "101319"] },
    "10133": { en: "Bush", skins: ["101330", "101331"] },
    "10134": { en: "Hazelwood", skins: ["101340"] },
    "10135": { en: "Bache", skins: ["101350", "101351", "101352"] },
    "10136": { en: "Hobby", skins: ["101360", "101361"] },
    "10137": { en: "Kalk", skins: ["101370", "101371"] },
    "10138": { en: "Kimberly", skins: ["101380", "101382"] },
    "10139": { en: "Mullany", skins: ["101390", "101392"] },
    "10140": { en: "Aylwin", skins: ["101400", "101401"] },
    "10141": { en: "Stanly", skins: ["101410"] },
    "10142": { en: "Smalley", skins: ["101420", "101421"] },
    "10143": { en: "Halsey Powell", skins: ["101430", "101431"] },
    "10144": { en: "Cooper", skins: ["101440", "101441", "101442"] },
    "10145": { en: "Allen M. Sumner", skins: ["101450", "101451", "101452"] },
    "10146": { en: "Stephen Potter", skins: ["101460", "101461"] },
    "10147": { en: "Morrison", skins: ["101470", "101471", "101472"] },
    "10148": { en: "Ingraham", skins: ["101480", "101481", "101482"] },
    "10149": { en: "Bristol", skins: ["101490", "101491", "101492"] },
    "10150": { en: "Hammann II", skins: ["101500", "101501", "101502"] },
    "10151": { en: "Laffey II", skins: ["101510", "101511", "101512"] },
    "10152": { en: "Bell", skins: ["101520", "101521"] },
    "10153": { en: "Miller", skins: ["101530", "101531", "101532"] },
    "10155": { en: "Clarence K. Bronson", skins: ["101550", "101551"] },
    "10156": { en: "Collett", skins: ["101560", "101561"] },
    "10157": { en: "Harrison", skins: ["101570", "101571"] },
    "10158": { en: "John Rodgers", skins: ["101580", "101581"] },
    "10201": { en: "Omaha", skins: ["102010"] },
    "10202": { en: "Raleigh", skins: ["102020"] },
    "10203": { en: "Brooklyn", skins: ["102030"] },
    "10204": { en: "Phoenix", skins: ["102040"] },
    "10205": { en: "Helena", skins: ["102050", "102051", "102052", "102053", "102054", "102058", "102059"] },
    "10206": { en: "Atlanta", skins: ["102060"] },
    "10207": { en: "Juneau", skins: ["102070", "102071", "102079"] },
    "10208": { en: "San Diego", skins: ["102080", "102081", "102088", "102089"] },
    "10209": { en: "Cleveland", skins: ["102090", "102091", "102092", "102093", "102094", "102095", "102096", "102097", "102098"] },
    "10210": { en: "Columbia", skins: ["102100", "102101", "102102"] },
    "10211": { en: "Richmond", skins: ["102110"] },
    "10212": { en: "Honolulu", skins: ["102120", "102121", "102122", "102123", "102124"] },
    "10213": { en: "St. Louis", skins: ["102130", "102131", "102132", "102133", "102134", "102139"] },
    "10214": { en: "Montpelier", skins: ["102140", "102141", "102142", "102143"] },
    "10215": { en: "Denver", skins: ["102150", "102151"] },
    "10216": { en: "Memphis", skins: ["102160", "102161", "102162", "102163"] },
    "10218": { en: "Concord", skins: ["102180", "102181", "102182"] },
    "10219": { en: "Lena", skins: ["102190"] },
    "10220": { en: "Clevelad", skins: ["102200"] },
    "10221": { en: "Li'l Sandy", skins: ["102210"] },
    "10222": { en: "San Juan", skins: ["102220", "102221"] },
    "10223": { en: "Birmingham", skins: ["102230", "102231", "102232", "102233", "102234"] },
    "10224": { en: "Cleveland \u03BC", skins: ["102240"] },
    "10225": { en: "Biloxi", skins: ["102250", "102251", "102252", "102253", "102254"] },
    "10226": { en: "Reno", skins: ["102260", "102261", "102262", "102263", "102264"] },
    "10227": { en: "Marblehead", skins: ["102270", "102271", "102272", "102273", "102274"] },
    "10229": { en: "Boise", skins: ["102290", "102291", "102292", "102293", "102294"] },
    "10231": { en: "Houston II", skins: ["102310", "102311"] },
    "10232": { en: "Boise \u03BC", skins: ["102320"] },
    "10233": { en: "Fargo", skins: ["102330", "102331"] },
    "10234": { en: "Santa Fe", skins: ["102340", "102341"] },
    "10235": { en: "Pasadena", skins: ["102350", "102351"] },
    "10236": { en: "Vicksburg", skins: ["102360", "102361", "102362"] },
    "1030001": { en: "", skins: ["10300010", "10300011"] },
    "1030002": { en: "", skins: ["10300020", "10300021"] },
    "1030003": { en: "", skins: ["10300030", "10300031"] },
    "1030004": { en: "", skins: ["10300040", "10300041"] },
    "1030005": { en: "", skins: ["10300050", "10300051"] },
    "1030006": { en: "", skins: ["10300060", "10300061"] },
    "10301": { en: "Pensacola", skins: ["103010"] },
    "10302": { en: "Salt Lake City", skins: ["103020"] },
    "10303": { en: "Northampton", skins: ["103030"] },
    "10304": { en: "Chicago", skins: ["103040"] },
    "10305": { en: "Houston", skins: ["103050"] },
    "10306": { en: "Portland", skins: ["103060", "103061", "103069"] },
    "10307": { en: "Indianapolis", skins: ["103070", "103071", "103072"] },
    "10308": { en: "Astoria", skins: ["103080", "103081", "103082"] },
    "10309": { en: "Quincy", skins: ["103090", "103091", "103092"] },
    "10310": { en: "Vincennes", skins: ["103100", "103101", "103102"] },
    "10311": { en: "Wichita", skins: ["103110", "103111", "103112"] },
    "10312": { en: "New Orleans", skins: ["103120", "103121", "103122"] },
    "10313": { en: "Minneapolis", skins: ["103130", "103131", "103132", "103133", "103138"] },
    "10314": { en: "San Francisco", skins: ["103140", "103141", "103142"] },
    "10316": { en: "Baltimore", skins: ["103160", "103161", "103162", "103163", "103164", "103165", "103168"] },
    "10324": { en: "Bremerton", skins: ["103240", "103241", "103242", "103243", "103244", "103245", "103248"] },
    "10325": { en: "Baltimore \u03BC", skins: ["103250"] },
    "10326": { en: "Northampton II", skins: ["103260", "103261", "103262"] },
    "10327": { en: "Louisville", skins: ["103270", "103271"] },
    "10328": { en: "Pittsburgh", skins: ["103280", "103281"] },
    "10329": { en: "Little Anchorage", skins: ["103290"] },
    "1040001": { en: "Kizuna AI", skins: ["10400010", "10400011"] },
    "1040002": { en: "Elegant Kizuna AI", skins: ["10400020"] },
    "1040003": { en: "Anniversary Kizuna AI", skins: ["10400030"] },
    "1040004": { en: "Super Gamer Kizuna AI", skins: ["10400040"] },
    "10401": { en: "Constellation", skins: ["104010", "104011"] },
    "1050001": { en: "Shirakami Fubuki", skins: ["10500010", "10500011"] },
    "1050002": { en: "Tokino Sora", skins: ["10500020", "10500021"] },
    "1050003": { en: "Minato Aqua", skins: ["10500030", "10500031"] },
    "1050004": { en: "Natsuiro Matsuri", skins: ["10500040", "10500041"] },
    "1050005": { en: "Nakiri Ayame", skins: ["10500050", "10500051"] },
    "1050006": { en: "Murasaki Shion", skins: ["10500060", "10500061"] },
    "1050007": { en: "\u014Ckami Mio", skins: ["10500070", "10500071"] },
    "10501": { en: "Nevada", skins: ["105010", "105011", "105019"] },
    "10502": { en: "Oklahoma", skins: ["105020", "105021", "105029"] },
    "10503": { en: "Pennsylvania", skins: ["105030", "105031"] },
    "10504": { en: "Arizona", skins: ["105040", "105041"] },
    "10507": { en: "Tennessee", skins: ["105070"] },
    "10508": { en: "California", skins: ["105080"] },
    "10509": { en: "Colorado", skins: ["105090", "105092", "105093", "105099"] },
    "10510": { en: "Maryland", skins: ["105100", "105102", "105109"] },
    "10511": { en: "West Virginia", skins: ["105110", "105112", "105119"] },
    "10512": { en: "North Carolina", skins: ["105120", "105121", "105122"] },
    "10513": { en: "Washington", skins: ["105130", "105131", "105132"] },
    "10514": { en: "South Dakota", skins: ["105140", "105141"] },
    "10515": { en: "Indiana", skins: ["105150", "105151"] },
    "10517": { en: "New Jersey", skins: ["105170", "105171", "105172", "105173", "105174", "105178"] },
    "10519": { en: "Massachusetts", skins: ["105190", "105191"] },
    "10520": { en: "Alabama", skins: ["105200", "105201", "105202"] },
    "1060001": { en: "Marie Rose", skins: ["10600010", "10600011", "10600012"] },
    "1060002": { en: "Honoka", skins: ["10600020", "10600021"] },
    "1060003": { en: "Kasumi", skins: ["10600030", "10600031"] },
    "1060004": { en: "Misaki", skins: ["10600040", "10600041", "10600042"] },
    "1060005": { en: "Nagisa", skins: ["10600050", "10600051"] },
    "1060006": { en: "Nyotengu", skins: ["10600060", "10600061"] },
    "1060007": { en: "Monica", skins: ["10600070", "10600071"] },
    "1060008": { en: "Luna", skins: ["10600080", "10600081"] },
    "1060009": { en: "Tamaki", skins: ["10600090", "10600091"] },
    "1060010": { en: "Elise", skins: ["10600100", "10600101"] },
    "1060011": { en: "Shizuku", skins: ["10600110", "10600111"] },
    "1060012": { en: "Shandy", skins: ["10600120", "10600121"] },
    "1060013": { en: "Tsukushi", skins: ["10600130", "10600131"] },
    "1060014": { en: "Patty", skins: ["10600140", "10600141"] },
    "1060015": { en: "Yukino", skins: ["10600150", "10600151"] },
    "10601": { en: "Long Island", skins: ["106010", "106011", "106013", "106014", "106015", "106019"] },
    "10602": { en: "Bogue", skins: ["106020", "106029"] },
    "10655": { en: "Casablanca", skins: ["106550", "106551"] },
    "1070001": { en: "Haruka Amami", skins: ["10700010", "10700011"] },
    "1070002": { en: "Chihaya Kisaragi", skins: ["10700020", "10700021"] },
    "1070003": { en: "Iori Minase", skins: ["10700030", "10700031"] },
    "1070004": { en: "Azusa Miura", skins: ["10700040", "10700041"] },
    "1070005": { en: "Ritsuko Akizuki", skins: ["10700050", "10700051"] },
    "1070006": { en: "Ami Futami", skins: ["10700060", "10700061"] },
    "1070007": { en: "Mami Futami", skins: ["10700070", "10700071"] },
    "10701": { en: "Langley", skins: ["107010", "107019"] },
    "10702": { en: "Lexington", skins: ["107020", "107021"] },
    "10703": { en: "Saratoga", skins: ["107030", "107031", "107032", "107033", "107034", "107035", "107036", "107037", "107038", "107039", "137030", "137031"] },
    "10704": { en: "Ranger", skins: ["107040", "107049"] },
    "10705": { en: "Yorktown", skins: ["107050", "107051", "107052", "107058"] },
    "10706": { en: "Enterprise", skins: ["107060", "107061", "107062", "107063", "107064", "107065", "107066", "107067", "107068", "137060", "137061"] },
    "10707": { en: "Hornet", skins: ["107070", "107071", "107072", "107073"] },
    "10708": { en: "Wasp", skins: ["107080"] },
    "10709": { en: "Essex", skins: ["107090", "107091", "107092", "107093", "107094", "107095", "107096", "107097", "107099", "137090"] },
    "10710": { en: "Yorktown II", skins: ["107100", "107101", "107102", "107103", "107104"] },
    "10711": { en: "Intrepid", skins: ["107110", "107111"] },
    "10712": { en: "Hornet II", skins: ["107120", "107121"] },
    "10713": { en: "Franklin", skins: ["107130", "107131"] },
    "10714": { en: "Ticonderoga", skins: ["107140", "107141", "107142"] },
    "10716": { en: "Lexington II", skins: ["107160", "107161"] },
    "10717": { en: "Bunker Hill", skins: ["107170", "107171"] },
    "10720": { en: "Bennington", skins: ["107200", "107201"] },
    "10722": { en: "Independence", skins: ["107220", "107221", "107222", "107223", "107224", "107225", "107229"] },
    "10723": { en: "Princeton", skins: ["107230", "107231", "107232", "107233"] },
    "10725": { en: "Cowpens", skins: ["107250", "107251"] },
    "10727": { en: "Langley II", skins: ["107270", "107271"] },
    "10729": { en: "Bataan", skins: ["107290", "107291"] },
    "10730": { en: "San Jacinto", skins: ["107300", "107301"] },
    "10738": { en: "Shangri-La", skins: ["107380", "107381", "107382"] },
    "10799": { en: "Little Enterprise", skins: ["107990"] },
    "1080001": { en: "Rikka Takarada", skins: ["10800010", "10800011", "10800012"] },
    "1080002": { en: "Akane Shinjo", skins: ["10800020", "10800021", "10800022"] },
    "1080003": { en: "Hass", skins: ["10800030", "10800031"] },
    "1080004": { en: "Namiko", skins: ["10800040", "10800041"] },
    "1080005": { en: "Yume Minami", skins: ["10800050", "10800051", "10800052"] },
    "1080006": { en: "Chise Asukagawa", skins: ["10800060", "10800061", "10800062"] },
    "1080007": { en: "Mujina", skins: ["10800070", "10800071"] },
    "1080008": { en: "The 2nd", skins: ["10800080", "10800081"] },
    "1080009": { en: "Princess Hime", skins: ["10800090", "10800091"] },
    "10801": { en: "Dace", skins: ["108010"] },
    "10802": { en: "Albacore", skins: ["108020", "108021", "108022"] },
    "10803": { en: "Cavalla", skins: ["108030", "108031", "108032"] },
    "10804": { en: "Bluegill", skins: ["108040", "108041"] },
    "10805": { en: "Albacore \u03BC", skins: ["108050"] },
    "10806": { en: "Archerfish", skins: ["108060", "108061", "108062"] },
    "10807": { en: "Nautilus", skins: ["108070", "108071", "108072"] },
    "10808": { en: "Flasher", skins: ["108080", "108081"] },
    "10809": { en: "Herring", skins: ["108090", "108091"] },
    "1090001": { en: "Reisalin Stout", skins: ["10900010", "10900011", "10900012"] },
    "1090002": { en: "Klaudia Valentz", skins: ["10900020", "10900021"] },
    "1090003": { en: "Patricia Abelheim", skins: ["10900030", "10900031"] },
    "1090004": { en: "Lila Decyrus", skins: ["10900040", "10900041"] },
    "1090005": { en: "Serri Glaus", skins: ["10900050", "10900051"] },
    "1090006": { en: "Kala Ideas", skins: ["10900060", "10900061"] },
    "1100001": { en: "Asuka", skins: ["11000010", "11000011"] },
    "1100002": { en: "Ikaruga", skins: ["11000020", "11000021"] },
    "1100003": { en: "Homura", skins: ["11000030", "11000031"] },
    "1100004": { en: "Yumi", skins: ["11000040", "11000041"] },
    "1100005": { en: "Fubuki", skins: ["11000050", "11000051"] },
    "1100006": { en: "Murasaki", skins: ["11000060", "11000061"] },
    "1100007": { en: "Y\u016Byaki", skins: ["11000070", "11000071"] },
    "110101": { en: "Evertsen", skins: ["1101010", "1101011", "1101012"] },
    "110201": { en: "De Zeven Provinci\xEBn", skins: ["1102010", "1102011", "1102012"] },
    "1110001": { en: "Lala Satalin Deviluke", skins: ["11100010", "11100011"] },
    "1110002": { en: "Nana Astar Deviluke", skins: ["11100020", "11100021"] },
    "1110003": { en: "Momo Belia Deviluke", skins: ["11100030", "11100031"] },
    "1110004": { en: "Golden Darkness", skins: ["11100040", "11100041"] },
    "1110005": { en: "Haruna Sairenji", skins: ["11100050", "11100051"] },
    "1110006": { en: "Yui Kotegawa", skins: ["11100060", "11100061"] },
    "1120001": { en: "BLACK\u2605ROCK SHOOTER", skins: ["11200010", "11200011"] },
    "1120002": { en: "DEAD MASTER", skins: ["11200020", "11200021"] },
    "11201": { en: "Vestal", skins: ["112010", "112011"] },
    "1130001": { en: "Yumia Liessfeldt", skins: ["11300010", "11300011"] },
    "1130002": { en: "Isla von Duerer", skins: ["11300020", "11300021"] },
    "1130003": { en: "Nina Friede", skins: ["11300030", "11300031"] },
    "1130004": { en: "Lenja", skins: ["11300040", "11300041"] },
    "1140001": { en: "Hestia", skins: ["11400010", "11400011"] },
    "1140002": { en: "Ryu Lion", skins: ["11400020", "11400021"] },
    "1150001": { en: "Tohka Yatogami", skins: ["11500010", "11500011"] },
    "1150002": { en: "Origami Tobiichi", skins: ["11500020", "11500021"] },
    "1150003": { en: "Kotori Itsuka", skins: ["11500030", "11500031"] },
    "1150004": { en: "Yoshino", skins: ["11500040", "11500041"] },
    "1150005": { en: "Kurumi Tokisaki", skins: ["11500050", "11500051"] },
    "1150006": { en: "Kaguya Yamai\u30FBYuzuru Yamai", skins: ["11500060", "11500061"] },
    "1170001": { en: "A2", skins: ["11700010", "11700011"] },
    "1170002": { en: "2B", skins: ["11700020", "11700021"] },
    "1180001": { en: "Liliel Angel Paratroopers/Ririsa", skins: ["11800010", "11800011"] },
    "1180002": { en: "Miriella Angel Paratroopers/Mikari", skins: ["11800020", "11800021"] },
    "11802": { en: "Guam", skins: ["118020", "118021", "118022"] },
    "119901": { en: "Gouden Leeuw", skins: ["1199010", "1199011"] },
    "129901": { en: "Valpara\xEDso", skins: ["1299010"] },
    "19901": { en: "Seattle", skins: ["199010", "199011", "199012", "199013"] },
    "19902": { en: "Georgia", skins: ["199020", "199021", "199022", "199023"] },
    "19903": { en: "Anchorage", skins: ["199030", "199031", "199032", "199033", "199038"] },
    "19904": { en: "Kearsarge", skins: ["199040", "199041", "199042", "199048"] },
    "19905": { en: "Halford", skins: ["199050", "199051"] },
    "19906": { en: "Kansas", skins: ["199060", "199061"] },
    "20101": { en: "Amazon", skins: ["201010", "201011", "201019"] },
    "20102": { en: "Acasta", skins: ["201020", "201021", "201022", "201023", "201029"] },
    "20103": { en: "Ardent", skins: ["201030", "201031", "201032", "201039"] },
    "20106": { en: "Beagle", skins: ["201060"] },
    "20107": { en: "Bulldog", skins: ["201070"] },
    "20108": { en: "Comet", skins: ["201080", "201089"] },
    "20109": { en: "Crescent", skins: ["201090", "201099"] },
    "20110": { en: "Cygnet", skins: ["201100", "201101", "201102", "201103", "201104", "201105", "201109"] },
    "20111": { en: "Foxhound", skins: ["201110", "201119"] },
    "20112": { en: "Fortune", skins: ["201120", "201121", "201129"] },
    "20113": { en: "Grenville", skins: ["201130"] },
    "20114": { en: "Glowworm", skins: ["201140", "201141", "201149"] },
    "20115": { en: "Griffin", skins: ["201150", "201151"] },
    "20116": { en: "Hardy", skins: ["201160", "201169"] },
    "20119": { en: "Hostile", skins: ["201190", "201191"] },
    "20120": { en: "Hunter", skins: ["201200"] },
    "20121": { en: "Javelin", skins: ["201210", "201212", "201213", "201214", "201215", "201216", "201217", "201218", "201219", "231210", "231211"] },
    "20122": { en: "Juno", skins: ["201220", "201221"] },
    "20123": { en: "Vampire", skins: ["201230", "201231", "201232", "201233", "201234", "201235", "201238"] },
    "20124": { en: "Jupiter", skins: ["201240", "201241"] },
    "20125": { en: "Jersey", skins: ["201250"] },
    "20126": { en: "Matchless", skins: ["201260", "201261"] },
    "20127": { en: "Musketeer", skins: ["201270"] },
    "20129": { en: "Echo", skins: ["201290"] },
    "20132": { en: "Eskimo", skins: ["201320", "201321"] },
    "20133": { en: "Icarus", skins: ["201330", "201331", "201332", "201333"] },
    "20134": { en: "Jervis", skins: ["201340", "201341"] },
    "20135": { en: "Janus", skins: ["201350", "201351", "201352", "201353", "201354", "201355", "201358"] },
    "20136": { en: "Hero", skins: ["201360", "201361"] },
    "20137": { en: "Nubian", skins: ["201370", "201371", "201372"] },
    "20138": { en: "Trafalgar", skins: ["201380", "201381"] },
    "20139": { en: "Gallant", skins: ["201390", "201391"] },
    "20140": { en: "Hasty", skins: ["201400", "201401"] },
    "20201": { en: "Leander", skins: ["202010", "202019"] },
    "20202": { en: "Achilles", skins: ["202020", "202029"] },
    "20203": { en: "Ajax", skins: ["202030", "202031", "202032", "202039"] },
    "20204": { en: "Dido", skins: ["202040", "202041", "202042"] },
    "20207": { en: "Southampton", skins: ["202070", "202071", "202072", "202078"] },
    "20208": { en: "Sheffield", skins: ["202080", "202081", "202082", "202083", "202084", "202085"] },
    "20209": { en: "Manchester", skins: ["202090", "202091", "202092"] },
    "20210": { en: "Gloucester", skins: ["202100", "202101", "202102"] },
    "20211": { en: "Edinburgh", skins: ["202110", "202111", "202112"] },
    "20212": { en: "Belfast", skins: ["202120", "202121", "202122", "202123", "202124", "202125", "202126", "202127", "202128", "202129"] },
    "20213": { en: "Arethusa", skins: ["202130"] },
    "20214": { en: "Galatea", skins: ["202140"] },
    "20215": { en: "Aurora", skins: ["202150", "202151", "202152", "202153", "202158"] },
    "20216": { en: "Fiji", skins: ["202160", "202161"] },
    "20217": { en: "Jamaica", skins: ["202170", "202171", "202172"] },
    "20218": { en: "Little Bel", skins: ["202180"] },
    "20219": { en: "Newcastle", skins: ["202190", "202191", "202199"] },
    "20220": { en: "Sirius", skins: ["202200", "202201", "202202", "202203", "202204", "202208"] },
    "20221": { en: "Curacoa", skins: ["202210", "202211", "202219"] },
    "20222": { en: "Curlew", skins: ["202220", "202221", "202229"] },
    "20223": { en: "Swiftsure", skins: ["202230", "202231", "202232", "202233"] },
    "20224": { en: "Black Prince", skins: ["202240", "202241", "202242", "202243", "202244", "202248"] },
    "20225": { en: "Sheffield \u03BC", skins: ["202250"] },
    "20226": { en: "Glasgow", skins: ["202260", "202261"] },
    "20227": { en: "Hermione", skins: ["202270", "202271", "202272", "202273", "202274", "202275", "202278"] },
    "20228": { en: "Dido \u03BC", skins: ["202280"] },
    "20229": { en: "Penelope", skins: ["202290", "202291", "202292"] },
    "20230": { en: "Charybdis", skins: ["202300", "202301", "202302", "202303"] },
    "20231": { en: "Bellona", skins: ["202310", "202311"] },
    "20232": { en: "Enterprise", skins: ["202320"] },
    "20233": { en: "Scylla", skins: ["202330", "202331", "202332", "202333", "202338"] },
    "20234": { en: "Liverpool", skins: ["202340", "202341"] },
    "20235": { en: "Cleopatra", skins: ["202350", "202351", "202352"] },
    "20236": { en: "Trinidad", skins: ["202360", "202361"] },
    "20237": { en: "Superb", skins: ["202370", "202371"] },
    "20238": { en: "Tiger", skins: ["202380", "202381", "202382"] },
    "20301": { en: "London", skins: ["203010", "203011", "203018", "203019"] },
    "20302": { en: "Shropshire", skins: ["203020", "203029"] },
    "20303": { en: "Kent", skins: ["203030"] },
    "20304": { en: "Suffolk", skins: ["203040", "203049"] },
    "20305": { en: "Norfolk", skins: ["203050"] },
    "20306": { en: "Dorsetshire", skins: ["203060"] },
    "20307": { en: "York", skins: ["203070", "203071", "203072", "203078", "203079"] },
    "20308": { en: "Exeter", skins: ["203080", "203081", "203089"] },
    "20309": { en: "Sussex", skins: ["203090", "203091", "203092"] },
    "20310": { en: "Little Cheshire", skins: ["203100"] },
    "20313": { en: "Devonshire", skins: ["203130", "203131"] },
    "20314": { en: "Surrey", skins: ["203140", "203141"] },
    "20401": { en: "Renown", skins: ["204010", "204011"] },
    "20402": { en: "Repulse", skins: ["204020", "204021"] },
    "20403": { en: "Hood", skins: ["204030", "204031", "204032", "204033", "204034", "204035", "204038"] },
    "20404": { en: "Little Renown", skins: ["204040"] },
    "20501": { en: "Queen Elizabeth", skins: ["205010", "205011", "205012", "205013", "205014", "205015", "205016"] },
    "20502": { en: "Warspite", skins: ["205020", "205021", "205022", "205023", "205029"] },
    "20503": { en: "Nelson", skins: ["205030", "205031", "205032", "205039"] },
    "20504": { en: "Rodney", skins: ["205040", "205041", "205043", "205048"] },
    "20505": { en: "King George V", skins: ["205050", "205051"] },
    "20506": { en: "Prince of Wales", skins: ["205060", "205061", "205062", "205064", "205065"] },
    "20507": { en: "Duke of York", skins: ["205070", "205072", "205073", "205074", "205075"] },
    "20509": { en: "Howe", skins: ["205090", "205091", "205092", "205093"] },
    "20510": { en: "Valiant", skins: ["205100", "205101", "205102"] },
    "20511": { en: "Revenge", skins: ["205110", "205111"] },
    "20513": { en: "Vanguard", skins: ["205130", "205131"] },
    "20514": { en: "Royal Oak", skins: ["205140", "205141"] },
    "20516": { en: "Lion", skins: ["205160", "205161", "205162"] },
    "20601": { en: "Hermes", skins: ["206010", "206019"] },
    "20602": { en: "Argus", skins: ["206020", "206021", "206022", "206023"] },
    "20603": { en: "Unicorn", skins: ["206030", "206031", "206032", "206033", "206034", "206035", "206036", "206037", "206038", "206039", "236030", "236031", "236032"] },
    "20604": { en: "Centaur", skins: ["206040", "206041", "206042"] },
    "20605": { en: "Chaser", skins: ["206050", "206051", "206052"] },
    "20606": { en: "Perseus", skins: ["206060", "206061", "206062"] },
    "20607": { en: "Albion", skins: ["206070", "206071", "206072", "206073", "206074"] },
    "20608": { en: "Theseus", skins: ["206080", "206081"] },
    "20701": { en: "Eagle", skins: ["207010", "207011"] },
    "20702": { en: "Ark Royal", skins: ["207020", "207021", "207022", "207023", "207024", "207025", "207028", "207029"] },
    "20703": { en: "Illustrious", skins: ["207030", "207031", "207032", "207033", "207035", "207036", "207037", "207038", "237030", "237031"] },
    "20704": { en: "Victorious", skins: ["207040", "207041", "207042", "207043"] },
    "20705": { en: "Formidable", skins: ["207050", "207051", "207052", "207053", "207054", "207055"] },
    "20706": { en: "Glorious", skins: ["207060", "207061", "207062"] },
    "20707": { en: "Implacable", skins: ["207070", "207071", "207072"] },
    "20709": { en: "Little Illustrious", skins: ["207090"] },
    "20711": { en: "Illustrious \u03BC", skins: ["207110"] },
    "20712": { en: "Indomitable", skins: ["207120", "207121", "207122"] },
    "20713": { en: "Little Formidable", skins: ["207130"] },
    "20714": { en: "Formidable \u03BC", skins: ["207140"] },
    "21301": { en: "Erebus", skins: ["213010", "213011", "213012"] },
    "21302": { en: "Terror", skins: ["213020", "213021"] },
    "21304": { en: "Abercrombie", skins: ["213040", "213041", "213042", "213043"] },
    "29901": { en: "Neptune", skins: ["299010", "299011", "299012", "299013"] },
    "29902": { en: "Monarch", skins: ["299020", "299021", "299022", "299023", "299024"] },
    "29903": { en: "Cheshire", skins: ["299030", "299031", "299032", "299033", "299034", "299035", "299038"] },
    "29904": { en: "Drake", skins: ["299040", "299041"] },
    "29905": { en: "Plymouth", skins: ["299050", "299051", "299052"] },
    "29906": { en: "Duncan", skins: ["299060"] },
    "30101": { en: "Fubuki", skins: ["301010", "301011", "301012", "301013", "301014", "301015", "301016"] },
    "30102": { en: "Shirayuki", skins: ["301020", "301021"] },
    "30104": { en: "Miyuki", skins: ["301040", "301041", "301042", "301043"] },
    "30105": { en: "Ayanami", skins: ["301050", "301051", "301052", "301053", "301054", "301055", "301056", "301057", "301058", "301059", "331050", "331051", "331052", "331053", "331054", "331055", "331056"] },
    "30109": { en: "Akatsuki", skins: ["301090", "301091", "301092", "301093", "301094"] },
    "30110": { en: "Hibiki", skins: ["301100", "301101"] },
    "30111": { en: "Ikazuchi", skins: ["301110", "301111", "301112", "301113", "301114"] },
    "30112": { en: "Inazuma", skins: ["301120", "301121", "301122", "301123", "301124"] },
    "30113": { en: "Shiratsuyu", skins: ["301130", "301131", "301132", "301139"] },
    "30114": { en: "Yuudachi", skins: ["301140", "301141", "301143", "301144", "301148", "301149"] },
    "30115": { en: "Shigure", skins: ["301150", "301151", "301152", "301153", "301159"] },
    "30116": { en: "Yukikaze", skins: ["301160", "301161", "301162", "301168"] },
    "30117": { en: "Kagerou", skins: ["301170", "301171", "301179"] },
    "30118": { en: "Shiranui", skins: ["301180", "301181", "301189"] },
    "30119": { en: "Amatsukaze", skins: ["301190", "301191", "301192"] },
    "30120": { en: "Nowaki", skins: ["301200"] },
    "30121": { en: "Hatsuharu", skins: ["301210", "301211", "301212", "301213", "301219"] },
    "30123": { en: "Wakaba", skins: ["301230", "301231", "301232"] },
    "30124": { en: "Hatsushimo", skins: ["301240", "301242", "301249"] },
    "30125": { en: "Ariake", skins: ["301250", "301251", "301259"] },
    "30126": { en: "Yuugure", skins: ["301260", "301261", "301262", "301263", "301264", "301265", "301269"] },
    "30127": { en: "Kuroshio", skins: ["301270"] },
    "30128": { en: "Oyashio", skins: ["301280"] },
    "30129": { en: "Shimakaze", skins: ["301290", "301291", "301292", "301293", "301294", "301295", "301296"] },
    "30130": { en: "Kamikaze", skins: ["301300", "301309"] },
    "30131": { en: "Matsukaze", skins: ["301310", "301319"] },
    "30132": { en: "Mutsuki", skins: ["301320", "301321", "301322", "301323", "301324", "301329"] },
    "30133": { en: "Kisaragi", skins: ["301330", "301331", "301339"] },
    "30135": { en: "Uzuki", skins: ["301350", "301351"] },
    "30137": { en: "Minazuki", skins: ["301370"] },
    "30138": { en: "Fumizuki", skins: ["301380", "301381"] },
    "30139": { en: "Nagatsuki", skins: ["301390", "301391"] },
    "30141": { en: "Mikazuki", skins: ["301410", "301411"] },
    "30147": { en: "Umikaze", skins: ["301470", "301471", "301472"] },
    "30148": { en: "Yamakaze", skins: ["301480", "301481"] },
    "30149": { en: "Kawakaze", skins: ["301490", "301491", "301492", "301498"] },
    "30154": { en: "Kiyonami", skins: ["301540", "301541"] },
    "30156": { en: "Niizuki", skins: ["301560"] },
    "30157": { en: "Harutsuki", skins: ["301570", "301571", "301572"] },
    "30158": { en: "Yoizuki", skins: ["301580", "301581", "301582"] },
    "30159": { en: "Urakaze", skins: ["301590", "301591", "301592"] },
    "30160": { en: "Isokaze", skins: ["301600", "301601", "301602"] },
    "30161": { en: "Hamakaze", skins: ["301610", "301611", "301612", "301619"] },
    "30162": { en: "Tanikaze", skins: ["301620", "301621", "301622", "301629"] },
    "30163": { en: "Asashio", skins: ["301630", "301631", "301632", "301633"] },
    "30164": { en: "Ooshio", skins: ["301640", "301641", "301642", "301643", "301644"] },
    "30165": { en: "Michishio", skins: ["301650", "301651"] },
    "30166": { en: "Arashio", skins: ["301660", "301661"] },
    "30172": { en: "Uranami", skins: ["301720", "301721"] },
    "30179": { en: "Hatakaze", skins: ["301790"] },
    "30180": { en: "Makinami", skins: ["301800", "301801"] },
    "30181": { en: "Kasumi", skins: ["301810", "301811", "301812", "301819"] },
    "30182": { en: "Hanazuki", skins: ["301820", "301821", "301822"] },
    "30183": { en: "Naganami", skins: ["301830", "301831", "301832", "301833", "301834", "301838"] },
    "30184": { en: "Suzutsuki", skins: ["301840", "301841", "301842"] },
    "30185": { en: "Oite", skins: ["301850", "301851", "301852"] },
    "30186": { en: "Kazagumo", skins: ["301860", "301861", "301862", "301863"] },
    "30188": { en: "Wakatsuki", skins: ["301880", "301881", "301882"] },
    "30189": { en: "Hatsuzuki", skins: ["301890", "301891", "301892", "301898"] },
    "30190": { en: "Asanagi", skins: ["301900", "301901"] },
    "30191": { en: "Suzunami", skins: ["301910", "301911"] },
    "30192": { en: "Taekaze", skins: ["301920", "301921"] },
    "30194": { en: "Fujinami", skins: ["301940", "301941"] },
    "30201": { en: "Yuubari", skins: ["302010", "302019"] },
    "30204": { en: "Nagara", skins: ["302040", "302041"] },
    "30205": { en: "Isuzu", skins: ["302050", "302051", "302052", "302053", "302054", "302059"] },
    "30206": { en: "Natori", skins: ["302060", "302061", "302062"] },
    "30207": { en: "Yura", skins: ["302070", "302071"] },
    "30208": { en: "Kinu", skins: ["302080", "302081", "302082", "302089"] },
    "30209": { en: "Abukuma", skins: ["302090", "302099"] },
    "30210": { en: "Mogami", skins: ["302100", "302109"] },
    "30211": { en: "Mikuma", skins: ["302110", "302111"] },
    "30212": { en: "Sendai", skins: ["302120", "302129"] },
    "30213": { en: "Jintsuu", skins: ["302130", "302131", "302132", "302139"] },
    "30214": { en: "Naka", skins: ["302140", "302141"] },
    "30220": { en: "Agano", skins: ["302200", "302201", "302202", "302203"] },
    "30221": { en: "Noshiro", skins: ["302210", "302211", "302212", "302213", "302214", "302215", "302216", "302217", "302218", "332210"] },
    "30223": { en: "Sakawa", skins: ["302230", "302231", "302232", "302233"] },
    "30224": { en: "Noshiro \u03BC", skins: ["302240"] },
    "30225": { en: "Watarase", skins: ["302250", "302251"] },
    "30226": { en: "Ayase", skins: ["302260", "302261"] },
    "30227": { en: "Minase", skins: ["302270", "302271"] },
    "30228": { en: "Kizu", skins: ["302280", "302281"] },
    "30229": { en: "Nayoro", skins: ["302290", "302291"] },
    "30301": { en: "Furutaka", skins: ["303010", "303019"] },
    "30302": { en: "Kako", skins: ["303020", "303029"] },
    "30303": { en: "Aoba", skins: ["303030"] },
    "30304": { en: "Kinugasa", skins: ["303040"] },
    "30306": { en: "Chikuma", skins: ["303060", "303061"] },
    "30307": { en: "Myoukou", skins: ["303070"] },
    "30308": { en: "Nachi", skins: ["303080", "303089"] },
    "30309": { en: "Ashigara", skins: ["303090", "303091", "303092"] },
    "30310": { en: "Haguro", skins: ["303100", "303101", "303102"] },
    "30311": { en: "Takao", skins: ["303110", "303112", "303113", "303114", "303115", "303116", "303117", "303118"] },
    "30312": { en: "Atago", skins: ["303120", "303121", "303122", "303123", "303124", "303125", "303128"] },
    "30313": { en: "Maya", skins: ["303130", "303131"] },
    "30314": { en: "Choukai", skins: ["303140", "303141", "303142"] },
    "30317": { en: "Suzuya", skins: ["303170", "303172"] },
    "30318": { en: "Kumano", skins: ["303180", "303181", "303182", "303183"] },
    "30319": { en: "Unzen", skins: ["303190", "303191", "303192"] },
    "30320": { en: "Asama", skins: ["303200", "303201"] },
    "30321": { en: "Unzen-chan", skins: ["303210"] },
    "30401": { en: "Kongou", skins: ["304010", "304011", "304012", "304013", "304014"] },
    "30402": { en: "Hiei", skins: ["304020", "304021", "304022", "304023"] },
    "30403": { en: "Haruna", skins: ["304030", "304031", "304032", "304033"] },
    "30404": { en: "Kirishima", skins: ["304040", "304041", "304042", "304043", "304044"] },
    "30405": { en: "Amagi", skins: ["304050", "304051", "304052"] },
    "30406": { en: "Hiei-chan", skins: ["304060"] },
    "30407": { en: "Amagi-chan", skins: ["304070"] },
    "30408": { en: "Kongou \u03BC", skins: ["304080"] },
    "30409": { en: "Azuchi", skins: ["304090", "304091", "304092"] },
    "30501": { en: "Fusou", skins: ["305010", "305011", "305012", "305018", "305019"] },
    "30502": { en: "Yamashiro", skins: ["305020", "305021", "305022", "305023", "305024", "305025", "305026", "305028", "305029"] },
    "30503": { en: "Ise", skins: ["305030", "305039"] },
    "30504": { en: "Hyuuga", skins: ["305040", "305049"] },
    "30505": { en: "Nagato", skins: ["305050", "305051", "305052", "305053", "305054", "305055", "305058"] },
    "30506": { en: "Mutsu", skins: ["305060", "305061", "305062"] },
    "30507": { en: "Kaga(BB)", skins: ["305070"] },
    "30508": { en: "Tosa", skins: ["305080", "305081", "305082"] },
    "30510": { en: "Musashi", skins: ["305100", "305101", "305102", "305103", "305108"] },
    "30511": { en: "Mikasa", skins: ["305110", "305111", "305112", "305113", "305114", "305115", "305118"] },
    "30512": { en: "Kii", skins: ["305120", "305121"] },
    "30513": { en: "Owari", skins: ["305130", "305131", "305132", "305138"] },
    "30514": { en: "Suruga", skins: ["305140", "305141", "305142", "305143"] },
    "30516": { en: "Oumi", skins: ["305160", "305161"] },
    "30517": { en: "Musashi-chan", skins: ["305170"] },
    "30601": { en: "Hiyou", skins: ["306010"] },
    "30602": { en: "Junyou", skins: ["306020"] },
    "30603": { en: "Houshou", skins: ["306030", "306031"] },
    "30604": { en: "Zuihou", skins: ["306040", "306041"] },
    "30605": { en: "Shouhou", skins: ["306050", "306051", "306059"] },
    "30606": { en: "Ryuujou", skins: ["306060", "306061", "306062", "306063"] },
    "30607": { en: "Ryuuhou", skins: ["306070", "306071"] },
    "30608": { en: "Chitose", skins: ["306080", "306081", "306082", "306083"] },
    "30609": { en: "Chiyoda", skins: ["306090", "306091", "306092"] },
    "30701": { en: "Akagi", skins: ["307010", "307011", "307012", "307013", "307014", "307015", "307018"] },
    "30702": { en: "Kaga", skins: ["307020", "307021", "307022", "307023", "307024", "307025", "307026", "307028"] },
    "30703": { en: "Souryuu", skins: ["307030", "307031", "307032", "307039"] },
    "30704": { en: "Hiryuu", skins: ["307040", "307041", "307049"] },
    "30705": { en: "Shoukaku", skins: ["307050", "307051", "307052", "307053", "307058"] },
    "30706": { en: "Zuikaku", skins: ["307060", "307061", "307062", "307063"] },
    "30707": { en: "Taihou", skins: ["307070", "307071", "307072", "307073", "307074", "307075", "307076", "307078"] },
    "30708": { en: "Shinano", skins: ["307080", "307081", "307082", "307083", "307084", "307085", "307088"] },
    "30709": { en: "Akagi-chan", skins: ["307090"] },
    "30710": { en: "Akagi \u03BC", skins: ["307100"] },
    "30711": { en: "Taihou \u03BC", skins: ["307110"] },
    "30712": { en: "Katsuragi", skins: ["307120", "307121", "307122"] },
    "30713": { en: "Taihou-chan", skins: ["307130"] },
    "30714": { en: "Shinano-chan", skins: ["307140"] },
    "30715": { en: "Amagi(CV)", skins: ["307150", "307151", "307152", "307158"] },
    "30716": { en: "Hakuhou", skins: ["307160", "307161", "307162"] },
    "30717": { en: "Unryuu", skins: ["307170", "307171", "307172"] },
    "30801": { en: "I-19", skins: ["308010", "308011", "308012", "308013"] },
    "30802": { en: "I-26", skins: ["308020", "308021", "308022"] },
    "30803": { en: "I-58", skins: ["308030"] },
    "30804": { en: "I-25", skins: ["308040", "308041", "308042"] },
    "30805": { en: "I-56", skins: ["308050", "308051"] },
    "30806": { en: "I-168", skins: ["308060", "308061"] },
    "31201": { en: "Akashi", skins: ["312010", "312011", "312012", "312013", "312014", "312018"] },
    "31701": { en: "I-13", skins: ["317010", "317011"] },
    "31702": { en: "I-404", skins: ["317020", "317021", "317022"] },
    "31703": { en: "I-14", skins: ["317030", "317031"] },
    "31901": { en: "Kashino", skins: ["319010", "319011", "319012", "319013", "319014"] },
    "39901": { en: "Ibuki", skins: ["399010", "399011", "399012", "399013", "399014", "399015"] },
    "39902": { en: "Izumo", skins: ["399020", "399021", "399022"] },
    "39903": { en: "Kitakaze", skins: ["399030", "399031", "399033"] },
    "39904": { en: "Azuma", skins: ["399040", "399041", "399042", "399048"] },
    "39905": { en: "Hakuryuu", skins: ["399050", "399051", "399052", "399053", "399054"] },
    "39906": { en: "Shimanto", skins: ["399060", "399061", "399062", "399063"] },
    "39907": { en: "Daisen", skins: ["399070", "399071", "399072"] },
    "39908": { en: "Takahashi", skins: ["399080"] },
    "40101": { en: "Z1", skins: ["401010", "401011", "401019"] },
    "40102": { en: "Z2", skins: ["401020", "401021", "401022"] },
    "40109": { en: "Z9", skins: ["401090", "401091"] },
    "40111": { en: "Z11", skins: ["401110", "401111", "401112"] },
    "40113": { en: "Z13", skins: ["401130", "401131"] },
    "40114": { en: "Z14", skins: ["401140", "401141"] },
    "40115": { en: "Z15", skins: ["401150", "401151"] },
    "40116": { en: "Z16", skins: ["401160", "401161"] },
    "40118": { en: "Z18", skins: ["401180"] },
    "40119": { en: "Z19", skins: ["401190"] },
    "40120": { en: "Z20", skins: ["401200"] },
    "40121": { en: "Z21", skins: ["401210"] },
    "40123": { en: "Z23", skins: ["401230", "401231", "401232", "401233", "401234", "401235", "401236", "401237", "401238", "401239", "431230", "431232", "431233", "431234"] },
    "40124": { en: "Z24", skins: ["401240", "401241", "401242", "401243"] },
    "40125": { en: "Z25", skins: ["401250", "401251"] },
    "40126": { en: "Z26", skins: ["401260", "401261"] },
    "40128": { en: "Z28", skins: ["401280", "401281", "401282"] },
    "40135": { en: "Z35", skins: ["401350", "401351", "401352", "401353"] },
    "40136": { en: "Z36", skins: ["401360"] },
    "40143": { en: "Z43", skins: ["401430", "401431"] },
    "40146": { en: "Z46", skins: ["401460", "401461", "401462", "401463", "401464", "401465", "401466"] },
    "40147": { en: "Z47", skins: ["401470", "401471", "401472"] },
    "40152": { en: "Z52", skins: ["401520", "401521", "401522"] },
    "40199": { en: "Otto von Alvensleben", skins: ["401990", "401991", "401992"] },
    "40201": { en: "K\xF6nigsberg", skins: ["402010"] },
    "40202": { en: "Karlsruhe", skins: ["402020", "402029"] },
    "40203": { en: "K\xF6ln", skins: ["402030", "402039"] },
    "40204": { en: "Leipzig", skins: ["402040", "402041", "402049"] },
    "40205": { en: "N\xFCrnberg", skins: ["402050", "402051"] },
    "40206": { en: "Magdeburg", skins: ["402060", "402061", "402062"] },
    "40207": { en: "Emden", skins: ["402070", "402071", "402072", "402073", "402074", "402075"] },
    "40208": { en: "Elbing", skins: ["402080", "402081", "402082", "402083"] },
    "40210": { en: "Regensburg", skins: ["402100", "402101", "402102"] },
    "40211": { en: "Duisburg", skins: ["402110", "402111"] },
    "40301": { en: "Admiral Hipper", skins: ["403010", "403012", "403019"] },
    "40302": { en: "Bl\xFCcher", skins: ["403020", "403021", "403022", "403023"] },
    "40303": { en: "Prinz Eugen", skins: ["403030", "403031", "403032", "403033", "403034", "403035", "403036", "403037", "403038"] },
    "40304": { en: "Deutschland", skins: ["403040", "403041", "403042", "403043", "403044"] },
    "40305": { en: "Admiral Graf Spee", skins: ["403050", "403051", "403052", "403053", "403054"] },
    "40307": { en: "Admiral Hipper \u03BC", skins: ["403070"] },
    "40308": { en: "Roon \u03BC", skins: ["403080"] },
    "40309": { en: "Prinz Heinrich", skins: ["403090", "403091", "403092", "403093", "403094"] },
    "40310": { en: "Prinz Adalbert", skins: ["403100", "403101", "403102", "403103"] },
    "40311": { en: "Yorck", skins: ["403110", "403111", "403112", "403113"] },
    "40312": { en: "Little Prinz Eugen", skins: ["403120"] },
    "40313": { en: "Little Spee", skins: ["403130"] },
    "40314": { en: "Friedrich Carl", skins: ["403140", "403141", "403142", "403143"] },
    "40315": { en: "Prinz Eugen \u03BC", skins: ["403150"] },
    "40316": { en: "Little \xC4gir", skins: ["403160"] },
    "40317": { en: "Prinz Moritz", skins: ["403170", "403171"] },
    "40401": { en: "Scharnhorst", skins: ["404010", "404011"] },
    "40402": { en: "Gneisenau", skins: ["404020", "404021"] },
    "40403": { en: "Seydlitz", skins: ["404030", "404031", "404032", "404033", "404034"] },
    "40404": { en: "L\xFCtzow", skins: ["404040", "404041", "404042", "404048"] },
    "40405": { en: "Br\xFCnhilde", skins: ["404050", "404051"] },
    "40406": { en: "Alvitr", skins: ["404060", "404061"] },
    "40407": { en: "Admiral Zenker", skins: ["404070", "404071"] },
    "40501": { en: "Bismarck", skins: ["405010", "405011", "405012", "405013", "405018"] },
    "40502": { en: "Tirpitz", skins: ["405020", "405021", "405022", "405023", "405024", "405025"] },
    "40503": { en: "Ulrich von Hutten", skins: ["405030", "405031", "405032", "405033", "405038"] },
    "40504": { en: "Th\xFCringen", skins: ["405040", "405041"] },
    "40505": { en: "Bismarck Zwei", skins: ["405050", "405051", "405052"] },
    "40506": { en: "Little Friedrich", skins: ["405060"] },
    "40507": { en: "G\xF6tz von Berlichingen", skins: ["405070", "405071"] },
    "40601": { en: "Weser", skins: ["406010", "406011", "406012", "406013", "406014"] },
    "40602": { en: "Elbe", skins: ["406020", "406021", "406022"] },
    "40603": { en: "Jade", skins: ["406030", "406031", "406032"] },
    "40701": { en: "Graf Zeppelin", skins: ["407010", "407011", "407012"] },
    "40702": { en: "Zeppy", skins: ["407020"] },
    "40703": { en: "Peter Strasser", skins: ["407030", "407031", "407032", "407033"] },
    "40704": { en: "Fritz Rumey", skins: ["407040", "407041", "407042"] },
    "40801": { en: "U-81", skins: ["408010", "408011", "408012"] },
    "40802": { en: "U-47", skins: ["408020", "408021", "408022", "408023", "408024", "408025"] },
    "40803": { en: "U-557", skins: ["408030"] },
    "40804": { en: "U-556", skins: ["408040", "408041", "408042", "408043"] },
    "40805": { en: "U-73", skins: ["408050", "408051", "408052"] },
    "40806": { en: "U-101", skins: ["408060", "408061"] },
    "40807": { en: "U-522", skins: ["408070"] },
    "40808": { en: "U-110", skins: ["408080", "408081", "408082", "408083", "408084", "408085"] },
    "40809": { en: "U-96", skins: ["408090", "408091", "408092", "408093"] },
    "40810": { en: "U-37", skins: ["408100", "408101", "408102"] },
    "40811": { en: "U-410", skins: ["408110", "408111", "408112"] },
    "40812": { en: "U-1206", skins: ["408120", "408121"] },
    "40813": { en: "U-31", skins: ["408130", "408131"] },
    "40814": { en: "U-552", skins: ["408140", "408141"] },
    "40815": { en: "U-2501", skins: ["408150", "408151"] },
    "49901": { en: "Roon", skins: ["499010", "499011", "499012", "499013", "499018"] },
    "49902": { en: "Friedrich der Gro\xDFe", skins: ["499020", "499021", "499022", "499023", "499024", "499028"] },
    "49903": { en: "Mainz", skins: ["499030", "499032", "499033"] },
    "49904": { en: "Odin", skins: ["499040", "499041"] },
    "49905": { en: "\xC4gir", skins: ["499050", "499051", "499052", "499053"] },
    "49906": { en: "August von Parseval", skins: ["499060", "499061", "499062", "499063"] },
    "49907": { en: "Prinz Rupprecht", skins: ["499070", "499071", "499072"] },
    "49908": { en: "Felix Schultz", skins: ["499080", "499081"] },
    "49909": { en: "Hindenburg", skins: ["499090", "499091", "499092"] },
    "49910": { en: "Mecklenburg", skins: ["499100", "499101"] },
    "49911": { en: "Max Immelmann", skins: ["499110"] },
    "50101": { en: "An Shan", skins: ["501010", "501012", "501019"] },
    "50102": { en: "Fu Shun", skins: ["501020", "501021", "501029"] },
    "50103": { en: "Chang Chun", skins: ["501030", "501031", "501032", "501039"] },
    "50104": { en: "Tai Yuan", skins: ["501040", "501041", "501042", "501049"] },
    "50105": { en: "Lung Wu", skins: ["501050", "501051", "501052"] },
    "50106": { en: "Hu Pen", skins: ["501060", "501061"] },
    "50107": { en: "Fei Yuen", skins: ["501070", "501071", "501072"] },
    "50108": { en: "Chang Feng", skins: ["501080", "501081", "501082"] },
    "50109": { en: "Fu Po", skins: ["501090", "501091"] },
    "50201": { en: "Yat Sen", skins: ["502010", "502011", "502012", "502013", "502018", "502019"] },
    "50202": { en: "Ning Hai", skins: ["502020", "502021", "502022", "502023", "502024", "502025", "502026", "502027", "502029"] },
    "50203": { en: "Ping Hai", skins: ["502030", "502031", "502032", "502033", "502034", "502035", "502036", "502037", "502039"] },
    "50204": { en: "Ying Swei", skins: ["502040", "502041", "502042", "502043", "502049"] },
    "50205": { en: "Chao Ho", skins: ["502050", "502051", "502052", "502053", "502059"] },
    "50207": { en: "Hai Tien", skins: ["502070", "502071", "502072", "502073", "502074", "502078"] },
    "50208": { en: "Hai Chi", skins: ["502080", "502081"] },
    "50209": { en: "Chi An", skins: ["502090", "502091", "502092"] },
    "50210": { en: "Hai Yung", skins: ["502100", "502101"] },
    "50212": { en: "Hai Chou", skins: ["502120", "502121", "502122"] },
    "50301": { en: "Chien Wu", skins: ["503010", "503011", "503012", "503013"] },
    "50302": { en: "Chang Wu", skins: ["503020", "503021"] },
    "50401": { en: "Huan Ch'ang", skins: ["504010", "504011"] },
    "50601": { en: "Chen Hai", skins: ["506010", "506011", "506012", "506013", "506018", "506019"] },
    "50602": { en: "Hwah Jah", skins: ["506020", "506021", "506022", "506029"] },
    "51901": { en: "Ting An", skins: ["519010", "519011", "519012"] },
    "59901": { en: "Harbin", skins: ["599010", "599011", "599012", "599018"] },
    "60102": { en: "Carabiniere", skins: ["601020", "601021"] },
    "60103": { en: "Vincenzo Gioberti", skins: ["601030", "601032"] },
    "60104": { en: "Maestrale", skins: ["601040", "601041"] },
    "60105": { en: "Libeccio", skins: ["601050", "601051"] },
    "60106": { en: "Nicoloso da Recco", skins: ["601060", "601061"] },
    "60107": { en: "Pompeo Magno", skins: ["601070", "601071"] },
    "60108": { en: "Alfredo Oriani", skins: ["601080", "601081"] },
    "60109": { en: "Emanuele Pessagno", skins: ["601090", "601091"] },
    "60110": { en: "Attilio Regolo", skins: ["601100", "601101", "601102"] },
    "60111": { en: "Giosu\xE8 Carducci", skins: ["601110", "601111"] },
    "60112": { en: "Ugolino Vivaldi", skins: ["601120", "601121"] },
    "60201": { en: "Duca degli Abruzzi", skins: ["602010", "602011"] },
    "60202": { en: "Giuseppe Garibaldi", skins: ["602020", "602021"] },
    "60203": { en: "Bartolomeo Colleoni", skins: ["602030", "602031"] },
    "60204": { en: "Alberto di Giussano", skins: ["602040", "602041"] },
    "60301": { en: "Trento", skins: ["603010", "603011"] },
    "60302": { en: "Zara", skins: ["603020", "603021"] },
    "60303": { en: "Pola", skins: ["603030", "603031"] },
    "60304": { en: "Trieste", skins: ["603040", "603041", "603042", "603043"] },
    "60305": { en: "Bolzano", skins: ["603050", "603051", "603052", "603053"] },
    "60306": { en: "Gorizia", skins: ["603060", "603061", "603062"] },
    "60501": { en: "Vittorio Veneto", skins: ["605010", "605011"] },
    "60502": { en: "Littorio", skins: ["605020", "605021", "605022", "605023", "605024"] },
    "60503": { en: "Roma", skins: ["605030", "605031", "605032"] },
    "60505": { en: "Conte di Cavour", skins: ["605050", "605051"] },
    "60506": { en: "Giulio Cesare", skins: ["605060", "605061", "605062"] },
    "60507": { en: "Andrea Doria", skins: ["605070", "605071"] },
    "60508": { en: "Raffaello", skins: ["605080", "605081", "605082"] },
    "60509": { en: "Francesco Caracciolo", skins: ["605090", "605091"] },
    "60701": { en: "Aquila", skins: ["607010", "607011", "607012"] },
    "60702": { en: "Impero", skins: ["607020", "607021", "607022"] },
    "60801": { en: "Torricelli", skins: ["608010", "608011"] },
    "60802": { en: "Leonardo da Vinci", skins: ["608020", "608021", "608022"] },
    "60803": { en: "Maggiore Baracca", skins: ["608030", "608031"] },
    "69901": { en: "Marco Polo", skins: ["699010", "699011", "699012"] },
    "69902": { en: "Napoli", skins: ["699020", "699021", "699022"] },
    "69903": { en: "Vittorio Cuniberti", skins: ["699030", "699031"] },
    "70102": { en: "Grozny", skins: ["701020", "701021", "701022", "701023", "701024", "701025"] },
    "70103": { en: "Minsk", skins: ["701030", "701031"] },
    "70104": { en: "Tashkent", skins: ["701040", "701041", "701042", "701043"] },
    "70105": { en: "Tashkent \u03BC", skins: ["701050"] },
    "70106": { en: "Stremitelny", skins: ["701060", "701061", "701062"] },
    "70107": { en: "Gremyashchy", skins: ["701070", "701071"] },
    "70108": { en: "Gromky", skins: ["701080", "701081"] },
    "70109": { en: "Soobrazitelny", skins: ["701090", "701091"] },
    "70110": { en: "Kiev", skins: ["701100", "701101", "701102"] },
    "70111": { en: "Ognevoy", skins: ["701110", "701111"] },
    "70112": { en: "Svirepy", skins: ["701120", "701121"] },
    "70113": { en: "Ozornoy", skins: ["701130", "701131"] },
    "70201": { en: "Avrora", skins: ["702010", "702011", "702012", "702013"] },
    "70202": { en: "Pamiat' Merkuria", skins: ["702020", "702021", "702022", "702023", "702024", "702025", "702029"] },
    "70203": { en: "Chapayev", skins: ["702030", "702031", "702032", "702033", "702034"] },
    "70204": { en: "Kirov", skins: ["702040", "702041", "702042", "702043"] },
    "70205": { en: "Kuybyshev", skins: ["702050", "702051", "702052"] },
    "70206": { en: "Murmansk", skins: ["702060", "702061", "702062"] },
    "70207": { en: "Voroshilov", skins: ["702070", "702071", "702072"] },
    "70208": { en: "Oleg", skins: ["702080", "702081"] },
    "70209": { en: "Krasny Kavkaz", skins: ["702090", "702091"] },
    "70210": { en: "Bogatyr", skins: ["702100", "702101"] },
    "70213": { en: "Molotov", skins: ["702130", "702131"] },
    "70301": { en: "Tallinn", skins: ["703010", "703011", "703012", "703013"] },
    "70302": { en: "Kursk", skins: ["703020", "703021", "703022"] },
    "70303": { en: "Moskva", skins: ["703030", "703031"] },
    "70501": { en: "Gangut", skins: ["705010", "705011", "705012"] },
    "70502": { en: "Sovetsky Soyuz", skins: ["705020", "705021", "705022", "705023"] },
    "70504": { en: "Sovetskaya Belorussiya", skins: ["705040", "705041", "705042"] },
    "70505": { en: "Sovetskaya Rossiya", skins: ["705050", "705051"] },
    "70506": { en: "Arkhangelsk", skins: ["705060", "705061", "705062"] },
    "70507": { en: "Sevastopol", skins: ["705070", "705071"] },
    "70508": { en: "Poltava", skins: ["705080", "705081"] },
    "70509": { en: "Kazan", skins: ["705090", "705091"] },
    "70510": { en: "Sinop", skins: ["705100", "705101"] },
    "70511": { en: "Imperatritsa Mariya", skins: ["705110", "705111"] },
    "70701": { en: "Volga", skins: ["707010", "707011"] },
    "71801": { en: "Kronshtadt", skins: ["718010", "718011", "718012"] },
    "79901": { en: "Chkalov", skins: ["799010", "799011"] },
    "79902": { en: "Admiral Nakhimov", skins: ["799020", "799021", "799022", "799023"] },
    "79903": { en: "Dmitri Donskoi", skins: ["799030", "799031"] },
    "80101": { en: "Le Triomphant", skins: ["801010"] },
    "80102": { en: "Forbin", skins: ["801020", "801021", "801022", "801023", "801028", "801029"] },
    "80103": { en: "Le T\xE9m\xE9raire", skins: ["801030", "801031", "801032", "801033"] },
    "80104": { en: "L'Opini\xE2tre", skins: ["801040", "801041"] },
    "80105": { en: "Le Hardi", skins: ["801050", "801051"] },
    "80106": { en: "L'Intr\xE9pide", skins: ["801060", "801061"] },
    "80107": { en: "Le Terrible", skins: ["801070", "801071", "801072"] },
    "80108": { en: "Maill\xE9 Br\xE9z\xE9", skins: ["801080", "801081", "801082"] },
    "80109": { en: "Le T\xE9m\xE9raire \u03BC", skins: ["801090"] },
    "80110": { en: "Le Fantasque", skins: ["801100", "801101", "801102"] },
    "80201": { en: "\xC9mile Bertin", skins: ["802010", "802011", "802012", "802013", "802014", "802019"] },
    "80202": { en: "Jeanne d'Arc", skins: ["802020", "802021", "802022", "802023"] },
    "80203": { en: "Guichen", skins: ["802030", "802031", "802032", "802033"] },
    "80204": { en: "Duguay-Trouin", skins: ["802040", "802041"] },
    "80205": { en: "Georges Leygues", skins: ["802050", "802051"] },
    "80301": { en: "Suffren", skins: ["803010", "803011", "803012"] },
    "80302": { en: "Brennus", skins: ["803020", "803021", "803022"] },
    "80303": { en: "Duquesne", skins: ["803030", "803031"] },
    "80401": { en: "Mass\xE9na", skins: ["804010", "804011"] },
    "80501": { en: "Richelieu", skins: ["805010", "805011", "805012"] },
    "80502": { en: "Lyon", skins: ["805020", "805021"] },
    "80503": { en: "Alsace", skins: ["805030", "805031", "805032"] },
    "80504": { en: "Normandie", skins: ["805040", "805041"] },
    "80601": { en: "Bois Belleau", skins: ["806010", "806011"] },
    "80602": { en: "Arromanches", skins: ["806020", "806021"] },
    "80701": { en: "B\xE9arn", skins: ["807010", "807011"] },
    "80702": { en: "Painlev\xE9", skins: ["807020", "807021", "807022", "807023"] },
    "80801": { en: "Surcouf", skins: ["808010", "808011", "808012"] },
    "81801": { en: "Cherbourg", skins: ["818010", "818011"] },
    "89901": { en: "Saint Louis", skins: ["899010", "899011", "899012", "899013"] },
    "89902": { en: "Champagne", skins: ["899020", "899021", "899028"] },
    "89903": { en: "Brest", skins: ["899030", "899031", "899032"] },
    "89904": { en: "Bayard", skins: ["899040", "899041"] },
    "89905": { en: "Orage", skins: ["899050"] },
    "90101": { en: "Le Mars", skins: ["901010", "901011", "901012", "901013", "901019"] },
    "90102": { en: "Tartu", skins: ["901020", "901021"] },
    "90103": { en: "Vauquelin", skins: ["901030", "901031", "901032", "901033"] },
    "90104": { en: "Kersaint", skins: ["901040", "901041", "901042"] },
    "90105": { en: "Fleuret", skins: ["901050", "901051"] },
    "90106": { en: "\xC9p\xE9e", skins: ["901060", "901061"] },
    "90107": { en: "Mogador", skins: ["901070", "901071", "901072", "901073", "901074"] },
    "90111": { en: "Le Malin", skins: ["901110", "901111", "901112", "901113"] },
    "90112": { en: "Le Malin \u03BC", skins: ["901120"] },
    "90113": { en: "L'Indomptable", skins: ["901130", "901131", "901132", "901133"] },
    "90114": { en: "L'Audacieux", skins: ["901140", "901141"] },
    "90115": { en: "Cassard", skins: ["901150", "901151"] },
    "90116": { en: "Chevalier Paul", skins: ["901160", "901161"] },
    "90201": { en: "La Galissonni\xE8re", skins: ["902010", "902011", "902012", "902013"] },
    "90202": { en: "Marseillaise", skins: ["902020", "902021"] },
    "90301": { en: "Foch", skins: ["903010", "903011", "903012"] },
    "90302": { en: "Alg\xE9rie", skins: ["903020", "903021", "903022", "903023"] },
    "90303": { en: "Dupleix", skins: ["903030", "903031"] },
    "90401": { en: "Dunkerque", skins: ["904010", "904011", "904012"] },
    "90402": { en: "Strasbourg", skins: ["904020", "904021"] },
    "90501": { en: "Jean Bart", skins: ["905010", "905011", "905012", "905013", "905014"] },
    "90502": { en: "Clemenceau", skins: ["905020", "905021"] },
    "90503": { en: "Gascogne \u03BC", skins: ["905030"] },
    "90701": { en: "Joffre", skins: ["907010", "907011", "907012", "907013"] },
    "960001": { en: "Royal Fortune", skins: ["9600010", "9600011", "9600012"] },
    "960002": { en: "S\xE3o Martinho", skins: ["9600020", "9600021"] },
    "960003": { en: "Golden Hind", skins: ["9600030", "9600031", "9600032", "9600033"] },
    "960004": { en: "Mary Celeste", skins: ["9600040", "9600041"] },
    "960005": { en: "Whydah", skins: ["9600050", "9600051"] },
    "960006": { en: "Adventure Galley", skins: ["9600060", "9600061"] },
    "960007": { en: "Ganj-i-Sawai", skins: ["9600070", "9600071", "9600072"] },
    "960008": { en: "Fancy", skins: ["9600080", "9600081"] },
    "960009": { en: "Amity", skins: ["9600090", "9600091"] },
    "960010": { en: "Portsmouth Adventure", skins: ["9600100", "9600101"] },
    "960011": { en: "Dolphin", skins: ["9600110", "9600111"] },
    "960012": { en: "Queen Anne's Revenge", skins: ["9600120", "9600121", "9600122"] },
    "960013": { en: "Lyme", skins: ["9600130", "9600131"] },
    "960014": { en: "Pearl", skins: ["9600140", "9600141"] },
    "960015": { en: "Royal James", skins: ["9600150", "9600151"] },
    "960016": { en: "Adventure", skins: ["9600160", "9600161"] },
    "960017": { en: "Merkuriy", skins: ["9600170", "9600171"] },
    "960018": { en: "J\xE1rnbar\xF0inn", skins: ["9600180", "9600181"] },
    "960019": { en: "Selimiye", skins: ["9600190", "9600191"] },
    "960020": { en: "Ormrinn Langi", skins: ["9600200", "9600201"] },
    "960021": { en: "Riyala Bey", skins: ["9600210", "9600211"] },
    "970101": { en: "Hunter META", skins: ["9701010"] },
    "970102": { en: "Fortune META", skins: ["9701020"] },
    "970103": { en: "Hatakaze META", skins: ["9701030"] },
    "970104": { en: "Kimberly META", skins: ["9701040"] },
    "970105": { en: "Vampire META", skins: ["9701050"] },
    "970106": { en: "Kasumi META", skins: ["9701060"] },
    "970107": { en: "Grenville META", skins: ["9701070"] },
    "970108": { en: "Kawakaze META", skins: ["9701080"] },
    "970109": { en: "Yuudachi META", skins: ["9701090"] },
    "970110": { en: "Dewey META", skins: ["9701100"] },
    "970111": { en: "Carabiniere META", skins: ["9701110"] },
    "970112": { en: "Bristol META", skins: ["9701120"] },
    "970113": { en: "Soobrazitelny META", skins: ["9701130"] },
    "970114": { en: "Kersaint META", skins: ["9701140"] },
    "970115": { en: "Le Terrible META", skins: ["9701150"] },
    "970201": { en: "Helena META", skins: ["9702010"] },
    "970202": { en: "Memphis META", skins: ["9702020"] },
    "970203": { en: "Sheffield META", skins: ["9702030"] },
    "970204": { en: "La Galissonni\xE8re META", skins: ["9702040"] },
    "970205": { en: "Jintsuu META", skins: ["9702050"] },
    "970206": { en: "Kirov META", skins: ["9702060"] },
    "970207": { en: "Pamiat' Merkuria META", skins: ["9702070"] },
    "970208": { en: "Boise META", skins: ["9702080"] },
    "970209": { en: "Cleveland META", skins: ["9702090"] },
    "970210": { en: "K\xF6ln META", skins: ["9702100"] },
    "970211": { en: "Regensburg META", skins: ["9702110"] },
    "970212": { en: "K\xF6nigsberg META", skins: ["9702120"] },
    "970213": { en: "N\xFCrnberg META", skins: ["9702130"] },
    "970301": { en: "Trento META", skins: ["9703010"] },
    "970302": { en: "Alg\xE9rie META", skins: ["9703020"] },
    "970303": { en: "Foch META", skins: ["9703030"] },
    "970304": { en: "Wichita META", skins: ["9703040"] },
    "970305": { en: "Admiral Hipper META", skins: ["9703050"] },
    "970306": { en: "Bolzano META", skins: ["9703060"] },
    "970401": { en: "Gneisenau META", skins: ["9704010"] },
    "970402": { en: "Scharnhorst META", skins: ["9704020"] },
    "970403": { en: "Repulse META", skins: ["9704030"] },
    "970404": { en: "Renown META", skins: ["9704040"] },
    "970405": { en: "Hiei META", skins: ["9704050"] },
    "970406": { en: "Dunkerque META", skins: ["9704060"] },
    "970501": { en: "Fusou META", skins: ["9705010"] },
    "970502": { en: "Yamashiro META", skins: ["9705020"] },
    "970503": { en: "Arizona META", skins: ["9705030"] },
    "970504": { en: "Queen Elizabeth META", skins: ["9705040"] },
    "970505": { en: "Rodney META", skins: ["9705050"] },
    "970506": { en: "Nagato META", skins: ["9705060"] },
    "970507": { en: "Giulio Cesare META", skins: ["9705070"] },
    "970508": { en: "Andrea Doria META", skins: ["9705080"] },
    "970509": { en: "Nevada META", skins: ["9705090"] },
    "970510": { en: "Gangut META", skins: ["9705100"] },
    "970511": { en: "Clemenceau META", skins: ["9705110"] },
    "970601": { en: "Hiyou META", skins: ["9706010"] },
    "970602": { en: "Junyou META", skins: ["9706020"] },
    "970603": { en: "Princeton META", skins: ["9706030"] },
    "970604": { en: "Houshou META", skins: ["9706040"] },
    "970605": { en: "Elbe META", skins: ["9706050"] },
    "970701": { en: "Hiryuu META", skins: ["9707010"] },
    "970702": { en: "Ark Royal META", skins: ["9707020"] },
    "970703": { en: "Souryuu META", skins: ["9707030"] },
    "970704": { en: "B\xE9arn META", skins: ["9707040"] },
    "970705": { en: "Taihou META", skins: ["9707050"] },
    "970706": { en: "Hornet META", skins: ["9707060"] },
    "970707": { en: "Glorious META", skins: ["9707070"] },
    "970708": { en: "Yorktown META", skins: ["9707080"] },
    "970709": { en: "Victorious META", skins: ["9707090"] },
    "970710": { en: "Saratoga META", skins: ["9707100"] },
    "970801": { en: "U-556 META", skins: ["9708010"] },
    "971201": { en: "Vestal META", skins: ["9712010"] },
    "971301": { en: "Erebus META", skins: ["9713010"] },
    "99901": { en: "Gascogne", skins: ["999010", "999011", "999012"] },
    "99902": { en: "Flandre", skins: ["999020", "999021"] }
  };

  // src/viewer/dock-facets.json
  var dock_facets_default = {
    "10000": { category: "Ordinary", rarity: 4, faction: 98, hull: 1, types: ["Static"] },
    "10001": { category: "Ordinary", rarity: 5, faction: 98, hull: 1, types: ["Static"] },
    "10002": { category: "Ordinary", rarity: 6, faction: 98, hull: 1, types: ["Dynamic", "Static"] },
    "1010001": { category: "Collaboration", rarity: 4, faction: 101, hull: 2, types: ["Static"] },
    "1010002": { category: "Collaboration", rarity: 4, faction: 101, hull: 3, types: ["Static"] },
    "1010003": { category: "Collaboration", rarity: 4, faction: 101, hull: 1, types: ["Static"] },
    "1010004": { category: "Collaboration", rarity: 4, faction: 101, hull: 7, types: ["Static"] },
    "1010005": { category: "Collaboration", rarity: 5, faction: 101, hull: 2, types: ["Static"] },
    "1010006": { category: "Collaboration", rarity: 5, faction: 101, hull: 3, types: ["Static"] },
    "1010007": { category: "Collaboration", rarity: 5, faction: 101, hull: 1, types: ["Static"] },
    "1010008": { category: "Collaboration", rarity: 5, faction: 101, hull: 7, types: ["Static"] },
    "10102": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10103": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10104": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10105": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10106": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10107": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10108": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10109": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10110": { category: "Ordinary", rarity: 6, faction: 1, hull: 1, types: ["Dynamic"] },
    "10111": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10112": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10113": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10114": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10115": { category: "Ordinary", rarity: 2, faction: 1, hull: 1, types: ["Static"] },
    "10116": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10117": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Dynamic", "Live2D", "Static"] },
    "10124": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10125": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10126": { category: "Ordinary", rarity: 5, faction: 1, hull: 1, types: ["Dynamic", "Live2D", "Static"] },
    "10127": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10129": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10130": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10131": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10133": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10134": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10135": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10136": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10137": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10138": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10139": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10140": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10141": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10142": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10143": { category: "Ordinary", rarity: 3, faction: 1, hull: 1, types: ["Static"] },
    "10144": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Live2D", "Static"] },
    "10145": { category: "Ordinary", rarity: 5, faction: 1, hull: 1, types: ["Live2D", "Static"] },
    "10146": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10147": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Dynamic", "Static"] },
    "10148": { category: "Ordinary", rarity: 5, faction: 1, hull: 1, types: ["Static"] },
    "10149": { category: "Ordinary", rarity: 5, faction: 1, hull: 1, types: ["Static"] },
    "10150": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10151": { category: "Ordinary", rarity: 6, faction: 1, hull: 1, types: ["Live2D", "Static"] },
    "10152": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10153": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10155": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10156": { category: "Ordinary", rarity: 5, faction: 1, hull: 1, types: ["Static"] },
    "10157": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10158": { category: "Ordinary", rarity: 4, faction: 1, hull: 1, types: ["Static"] },
    "10201": { category: "Ordinary", rarity: 2, faction: 1, hull: 2, types: ["Static"] },
    "10202": { category: "Ordinary", rarity: 2, faction: 1, hull: 2, types: ["Static"] },
    "10203": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10204": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10205": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "10206": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10207": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10208": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Dynamic", "Static"] },
    "10209": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Live2D", "Static"] },
    "10210": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10211": { category: "Ordinary", rarity: 2, faction: 1, hull: 2, types: ["Static"] },
    "10212": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Live2D", "Static"] },
    "10213": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Live2D", "Static"] },
    "10214": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Static"] },
    "10215": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10216": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10218": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10219": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10220": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10221": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10222": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Static"] },
    "10223": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10224": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10225": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10226": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Live2D", "Static"] },
    "10227": { category: "Ordinary", rarity: 3, faction: 1, hull: 2, types: ["Dynamic", "Static"] },
    "10229": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Live2D", "Static"] },
    "10231": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Static"] },
    "10232": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Static"] },
    "10233": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Dynamic", "Static"] },
    "10234": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Static"] },
    "10235": { category: "Ordinary", rarity: 4, faction: 1, hull: 2, types: ["Dynamic", "Static"] },
    "10236": { category: "Ordinary", rarity: 5, faction: 1, hull: 2, types: ["Dynamic", "Static"] },
    "1030001": { category: "Collaboration", rarity: 5, faction: 103, hull: 3, types: ["Static"] },
    "1030002": { category: "Collaboration", rarity: 5, faction: 103, hull: 1, types: ["Static"] },
    "1030003": { category: "Collaboration", rarity: 5, faction: 103, hull: 2, types: ["Static"] },
    "1030004": { category: "Collaboration", rarity: 4, faction: 103, hull: 6, types: ["Static"] },
    "1030005": { category: "Collaboration", rarity: 4, faction: 103, hull: 6, types: ["Static"] },
    "1030006": { category: "Collaboration", rarity: 4, faction: 103, hull: 7, types: ["Static"] },
    "10301": { category: "Ordinary", rarity: 2, faction: 1, hull: 3, types: ["Static"] },
    "10302": { category: "Ordinary", rarity: 2, faction: 1, hull: 3, types: ["Static"] },
    "10303": { category: "Ordinary", rarity: 3, faction: 1, hull: 3, types: ["Static"] },
    "10304": { category: "Ordinary", rarity: 3, faction: 1, hull: 3, types: ["Static"] },
    "10305": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10306": { category: "Ordinary", rarity: 3, faction: 1, hull: 3, types: ["Static"] },
    "10307": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10308": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10309": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10310": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10311": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10312": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Dynamic", "Static"] },
    "10313": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Static"] },
    "10314": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Static"] },
    "10316": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Live2D", "Static"] },
    "10324": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "10325": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "10326": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Live2D", "Static"] },
    "10327": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Dynamic", "Static"] },
    "10328": { category: "Ordinary", rarity: 5, faction: 1, hull: 3, types: ["Live2D", "Static"] },
    "10329": { category: "Ordinary", rarity: 4, faction: 1, hull: 3, types: ["Static"] },
    "1040001": { category: "Collaboration", rarity: 4, faction: 104, hull: 1, types: ["Static"] },
    "1040002": { category: "Collaboration", rarity: 5, faction: 104, hull: 3, types: ["Static"] },
    "1040003": { category: "Collaboration", rarity: 5, faction: 104, hull: 7, types: ["Static"] },
    "1040004": { category: "Collaboration", rarity: 5, faction: 104, hull: 5, types: ["Static"] },
    "10401": { category: "Ordinary", rarity: 5, faction: 1, hull: 4, types: ["Dynamic", "Static"] },
    "1050001": { category: "Collaboration", rarity: 5, faction: 105, hull: 1, types: ["Static"] },
    "1050002": { category: "Collaboration", rarity: 5, faction: 105, hull: 7, types: ["Static"] },
    "1050003": { category: "Collaboration", rarity: 5, faction: 105, hull: 8, types: ["Static"] },
    "1050004": { category: "Collaboration", rarity: 4, faction: 105, hull: 1, types: ["Static"] },
    "1050005": { category: "Collaboration", rarity: 4, faction: 105, hull: 3, types: ["Static"] },
    "1050006": { category: "Collaboration", rarity: 4, faction: 105, hull: 6, types: ["Static"] },
    "1050007": { category: "Collaboration", rarity: 4, faction: 105, hull: 7, types: ["Static"] },
    "10501": { category: "Ordinary", rarity: 2, faction: 1, hull: 5, types: ["Static"] },
    "10502": { category: "Ordinary", rarity: 2, faction: 1, hull: 5, types: ["Static"] },
    "10503": { category: "Ordinary", rarity: 3, faction: 1, hull: 5, types: ["Static"] },
    "10504": { category: "Ordinary", rarity: 4, faction: 1, hull: 5, types: ["Static"] },
    "10507": { category: "Ordinary", rarity: 3, faction: 1, hull: 5, types: ["Static"] },
    "10508": { category: "Ordinary", rarity: 3, faction: 1, hull: 5, types: ["Static"] },
    "10509": { category: "Ordinary", rarity: 4, faction: 1, hull: 5, types: ["Static"] },
    "10510": { category: "Ordinary", rarity: 4, faction: 1, hull: 5, types: ["Static"] },
    "10511": { category: "Ordinary", rarity: 4, faction: 1, hull: 5, types: ["Static"] },
    "10512": { category: "Ordinary", rarity: 5, faction: 1, hull: 5, types: ["Dynamic", "Live2D", "Static"] },
    "10513": { category: "Ordinary", rarity: 5, faction: 1, hull: 5, types: ["Dynamic", "Static"] },
    "10514": { category: "Ordinary", rarity: 5, faction: 1, hull: 5, types: ["Static"] },
    "10515": { category: "Ordinary", rarity: 5, faction: 1, hull: 5, types: ["Dynamic", "Static"] },
    "10517": { category: "Ordinary", rarity: 6, faction: 1, hull: 5, types: ["Dynamic", "Live2D", "Static"] },
    "10519": { category: "Ordinary", rarity: 5, faction: 1, hull: 5, types: ["Static"] },
    "10520": { category: "Ordinary", rarity: 5, faction: 1, hull: 5, types: ["Dynamic", "Static"] },
    "1060001": { category: "Collaboration", rarity: 5, faction: 106, hull: 1, types: ["Live2D", "Static"] },
    "1060002": { category: "Collaboration", rarity: 5, faction: 106, hull: 5, types: ["Static"] },
    "1060003": { category: "Collaboration", rarity: 5, faction: 106, hull: 3, types: ["Static"] },
    "1060004": { category: "Collaboration", rarity: 5, faction: 106, hull: 2, types: ["Static"] },
    "1060005": { category: "Collaboration", rarity: 4, faction: 106, hull: 5, types: ["Static"] },
    "1060006": { category: "Collaboration", rarity: 4, faction: 106, hull: 7, types: ["Static"] },
    "1060007": { category: "Collaboration", rarity: 4, faction: 106, hull: 2, types: ["Static"] },
    "1060008": { category: "Collaboration", rarity: 5, faction: 106, hull: 6, types: ["Dynamic", "Static"] },
    "1060009": { category: "Collaboration", rarity: 5, faction: 106, hull: 4, types: ["Static"] },
    "1060010": { category: "Collaboration", rarity: 5, faction: 106, hull: 7, types: ["Static"] },
    "1060011": { category: "Collaboration", rarity: 5, faction: 106, hull: 5, types: ["Static"] },
    "1060012": { category: "Collaboration", rarity: 5, faction: 106, hull: 3, types: ["Static"] },
    "1060013": { category: "Collaboration", rarity: 5, faction: 106, hull: 1, types: ["Static"] },
    "1060014": { category: "Collaboration", rarity: 5, faction: 106, hull: 8, types: ["Static"] },
    "1060015": { category: "Collaboration", rarity: 5, faction: 106, hull: 2, types: ["Static"] },
    "10601": { category: "Ordinary", rarity: 3, faction: 1, hull: 6, types: ["Static"] },
    "10602": { category: "Ordinary", rarity: 2, faction: 1, hull: 6, types: ["Static"] },
    "10655": { category: "Ordinary", rarity: 3, faction: 1, hull: 6, types: ["Static"] },
    "1070001": { category: "Collaboration", rarity: 5, faction: 107, hull: 2, types: ["Static"] },
    "1070002": { category: "Collaboration", rarity: 5, faction: 107, hull: 7, types: ["Static"] },
    "1070003": { category: "Collaboration", rarity: 5, faction: 107, hull: 5, types: ["Static"] },
    "1070004": { category: "Collaboration", rarity: 5, faction: 107, hull: 3, types: ["Static"] },
    "1070005": { category: "Collaboration", rarity: 4, faction: 107, hull: 19, types: ["Static"] },
    "1070006": { category: "Collaboration", rarity: 4, faction: 107, hull: 8, types: ["Static"] },
    "1070007": { category: "Collaboration", rarity: 4, faction: 107, hull: 8, types: ["Static"] },
    "10701": { category: "Ordinary", rarity: 2, faction: 1, hull: 6, types: ["Static"] },
    "10702": { category: "Ordinary", rarity: 4, faction: 1, hull: 7, types: ["Static"] },
    "10703": { category: "Ordinary", rarity: 4, faction: 1, hull: 7, types: ["Static"] },
    "10704": { category: "Ordinary", rarity: 2, faction: 1, hull: 6, types: ["Static"] },
    "10705": { category: "Ordinary", rarity: 4, faction: 1, hull: 7, types: ["Static"] },
    "10706": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Live2D", "Static"] },
    "10707": { category: "Ordinary", rarity: 4, faction: 1, hull: 7, types: ["Static"] },
    "10708": { category: "Ordinary", rarity: 3, faction: 1, hull: 7, types: ["Static"] },
    "10709": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "10710": { category: "Ordinary", rarity: 6, faction: 1, hull: 7, types: ["Live2D", "Static"] },
    "10711": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Static"] },
    "10712": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Static"] },
    "10713": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Dynamic", "Static"] },
    "10714": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Static"] },
    "10716": { category: "Ordinary", rarity: 6, faction: 1, hull: 7, types: ["Live2D", "Static"] },
    "10717": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Static"] },
    "10720": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Live2D", "Static"] },
    "10722": { category: "Ordinary", rarity: 4, faction: 1, hull: 6, types: ["Static"] },
    "10723": { category: "Ordinary", rarity: 4, faction: 1, hull: 6, types: ["Static"] },
    "10725": { category: "Ordinary", rarity: 5, faction: 1, hull: 6, types: ["Live2D", "Static"] },
    "10727": { category: "Ordinary", rarity: 4, faction: 1, hull: 6, types: ["Static"] },
    "10729": { category: "Ordinary", rarity: 4, faction: 1, hull: 6, types: ["Static"] },
    "10730": { category: "Ordinary", rarity: 4, faction: 1, hull: 6, types: ["Static"] },
    "10738": { category: "Ordinary", rarity: 5, faction: 1, hull: 7, types: ["Static"] },
    "10799": { category: "Ordinary", rarity: 4, faction: 1, hull: 7, types: ["Static"] },
    "1080001": { category: "Collaboration", rarity: 5, faction: 108, hull: 2, types: ["Static"] },
    "1080002": { category: "Collaboration", rarity: 5, faction: 108, hull: 5, types: ["Static"] },
    "1080003": { category: "Collaboration", rarity: 4, faction: 108, hull: 2, types: ["Static"] },
    "1080004": { category: "Collaboration", rarity: 4, faction: 108, hull: 3, types: ["Static"] },
    "1080005": { category: "Collaboration", rarity: 5, faction: 108, hull: 3, types: ["Static"] },
    "1080006": { category: "Collaboration", rarity: 5, faction: 108, hull: 7, types: ["Static"] },
    "1080007": { category: "Collaboration", rarity: 4, faction: 108, hull: 5, types: ["Static"] },
    "1080008": { category: "Collaboration", rarity: 5, faction: 108, hull: 10, types: ["Static"] },
    "1080009": { category: "Collaboration", rarity: 5, faction: 108, hull: 19, types: ["Static"] },
    "10801": { category: "Ordinary", rarity: 4, faction: 1, hull: 8, types: ["Static"] },
    "10802": { category: "Ordinary", rarity: 5, faction: 1, hull: 8, types: ["Static"] },
    "10803": { category: "Ordinary", rarity: 5, faction: 1, hull: 8, types: ["Static"] },
    "10804": { category: "Ordinary", rarity: 4, faction: 1, hull: 8, types: ["Static"] },
    "10805": { category: "Ordinary", rarity: 4, faction: 1, hull: 8, types: ["Static"] },
    "10806": { category: "Ordinary", rarity: 5, faction: 1, hull: 8, types: ["Static"] },
    "10807": { category: "Ordinary", rarity: 4, faction: 1, hull: 8, types: ["Static"] },
    "10808": { category: "Ordinary", rarity: 5, faction: 1, hull: 8, types: ["Static"] },
    "10809": { category: "Ordinary", rarity: 4, faction: 1, hull: 8, types: ["Static"] },
    "1090001": { category: "Collaboration", rarity: 5, faction: 109, hull: 2, types: ["Dynamic", "Static"] },
    "1090002": { category: "Collaboration", rarity: 5, faction: 109, hull: 6, types: ["Static"] },
    "1090003": { category: "Collaboration", rarity: 5, faction: 109, hull: 5, types: ["Static"] },
    "1090004": { category: "Collaboration", rarity: 4, faction: 109, hull: 3, types: ["Static"] },
    "1090005": { category: "Collaboration", rarity: 4, faction: 109, hull: 7, types: ["Static"] },
    "1090006": { category: "Collaboration", rarity: 5, faction: 109, hull: 18, types: ["Dynamic", "Static"] },
    "1100001": { category: "Collaboration", rarity: 5, faction: 110, hull: 2, types: ["Static"] },
    "1100002": { category: "Collaboration", rarity: 5, faction: 110, hull: 3, types: ["Static"] },
    "1100003": { category: "Collaboration", rarity: 5, faction: 110, hull: 8, types: ["Static"] },
    "1100004": { category: "Collaboration", rarity: 5, faction: 110, hull: 7, types: ["Static"] },
    "1100005": { category: "Collaboration", rarity: 5, faction: 110, hull: 5, types: ["Static"] },
    "1100006": { category: "Collaboration", rarity: 4, faction: 110, hull: 6, types: ["Static"] },
    "1100007": { category: "Collaboration", rarity: 4, faction: 110, hull: 3, types: ["Static"] },
    "110101": { category: "Ordinary", rarity: 4, faction: 11, hull: 1, types: ["Dynamic", "Static"] },
    "110201": { category: "Ordinary", rarity: 5, faction: 11, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "1110001": { category: "Collaboration", rarity: 5, faction: 111, hull: 3, types: ["Static"] },
    "1110002": { category: "Collaboration", rarity: 5, faction: 111, hull: 1, types: ["Static"] },
    "1110003": { category: "Collaboration", rarity: 5, faction: 111, hull: 2, types: ["Static"] },
    "1110004": { category: "Collaboration", rarity: 5, faction: 111, hull: 5, types: ["Static"] },
    "1110005": { category: "Collaboration", rarity: 4, faction: 111, hull: 4, types: ["Static"] },
    "1110006": { category: "Collaboration", rarity: 4, faction: 111, hull: 7, types: ["Static"] },
    "1120001": { category: "Collaboration", rarity: 5, faction: 112, hull: 4, types: ["Dynamic", "Static"] },
    "1120002": { category: "Collaboration", rarity: 5, faction: 112, hull: 7, types: ["Dynamic", "Static"] },
    "11201": { category: "Ordinary", rarity: 4, faction: 1, hull: 12, types: ["Static"] },
    "1130001": { category: "Collaboration", rarity: 5, faction: 113, hull: 6, types: ["Dynamic", "Static"] },
    "1130002": { category: "Collaboration", rarity: 5, faction: 113, hull: 2, types: ["Dynamic", "Static"] },
    "1130003": { category: "Collaboration", rarity: 5, faction: 113, hull: 5, types: ["Dynamic", "Static"] },
    "1130004": { category: "Collaboration", rarity: 5, faction: 113, hull: 1, types: ["Dynamic", "Static"] },
    "1140001": { category: "Collaboration", rarity: 5, faction: 114, hull: 12, types: ["Dynamic", "Static"] },
    "1140002": { category: "Collaboration", rarity: 5, faction: 114, hull: 2, types: ["Dynamic", "Static"] },
    "1150001": { category: "Collaboration", rarity: 5, faction: 115, hull: 3, types: ["Dynamic", "Static"] },
    "1150002": { category: "Collaboration", rarity: 5, faction: 115, hull: 7, types: ["Dynamic", "Static"] },
    "1150003": { category: "Collaboration", rarity: 5, faction: 115, hull: 5, types: ["Dynamic", "Static"] },
    "1150004": { category: "Collaboration", rarity: 5, faction: 115, hull: 6, types: ["Dynamic", "Static"] },
    "1150005": { category: "Collaboration", rarity: 5, faction: 115, hull: 2, types: ["Dynamic", "Static"] },
    "1150006": { category: "Collaboration", rarity: 5, faction: 115, hull: 2, types: ["Dynamic", "Static"] },
    "1170001": { category: "Collaboration", rarity: 5, faction: 117, hull: 3, types: ["Static"] },
    "1170002": { category: "Collaboration", rarity: 5, faction: 117, hull: 2, types: ["Static"] },
    "1180001": { category: "Collaboration", rarity: 5, faction: 118, hull: 6, types: ["Dynamic", "Static"] },
    "1180002": { category: "Collaboration", rarity: 5, faction: 118, hull: 2, types: ["Dynamic", "Static"] },
    "11802": { category: "Ordinary", rarity: 6, faction: 1, hull: 18, types: ["Dynamic", "Live2D"] },
    "119901": { category: "Research", rarity: 6, faction: 11, hull: 3, types: ["Dynamic", "Live2D"] },
    "129901": { category: "Research", rarity: 6, faction: 12, hull: 5, types: ["Dynamic", "Static"] },
    "19901": { category: "Research", rarity: 5, faction: 1, hull: 2, types: ["Static"] },
    "19902": { category: "Research", rarity: 5, faction: 1, hull: 5, types: ["Static"] },
    "19903": { category: "Research", rarity: 5, faction: 1, hull: 3, types: ["Live2D", "Static"] },
    "19904": { category: "Research", rarity: 6, faction: 1, hull: 10, types: ["Dynamic", "Live2D", "Static"] },
    "19905": { category: "Research", rarity: 5, faction: 1, hull: 1, types: ["Dynamic", "Static"] },
    "19906": { category: "Research", rarity: 5, faction: 1, hull: 5, types: ["Dynamic", "Static"] },
    "20101": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20102": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20103": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20106": { category: "Ordinary", rarity: 2, faction: 2, hull: 1, types: ["Static"] },
    "20107": { category: "Ordinary", rarity: 2, faction: 2, hull: 1, types: ["Static"] },
    "20108": { category: "Ordinary", rarity: 2, faction: 2, hull: 1, types: ["Static"] },
    "20109": { category: "Ordinary", rarity: 2, faction: 2, hull: 1, types: ["Static"] },
    "20110": { category: "Ordinary", rarity: 2, faction: 2, hull: 1, types: ["Static"] },
    "20111": { category: "Ordinary", rarity: 2, faction: 2, hull: 1, types: ["Static"] },
    "20112": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20113": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20114": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20115": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20116": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20119": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Live2D", "Static"] },
    "20120": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20121": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Live2D", "Static"] },
    "20122": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20123": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Live2D", "Static"] },
    "20124": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20125": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20126": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20127": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20129": { category: "Ordinary", rarity: 3, faction: 2, hull: 1, types: ["Static"] },
    "20132": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20133": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20134": { category: "Ordinary", rarity: 5, faction: 2, hull: 1, types: ["Static"] },
    "20135": { category: "Ordinary", rarity: 5, faction: 2, hull: 1, types: ["Dynamic", "Live2D", "Static"] },
    "20136": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20137": { category: "Ordinary", rarity: 5, faction: 2, hull: 1, types: ["Static"] },
    "20138": { category: "Ordinary", rarity: 6, faction: 2, hull: 1, types: ["Dynamic", "Live2D"] },
    "20139": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Dynamic", "Static"] },
    "20140": { category: "Ordinary", rarity: 4, faction: 2, hull: 1, types: ["Static"] },
    "20201": { category: "Ordinary", rarity: 2, faction: 2, hull: 2, types: ["Static"] },
    "20202": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20203": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20204": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Dynamic", "Static"] },
    "20207": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20208": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20209": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20210": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Dynamic", "Static"] },
    "20211": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20212": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "20213": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20214": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20215": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Live2D", "Static"] },
    "20216": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20217": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20218": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20219": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20220": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Live2D", "Static"] },
    "20221": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20222": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20223": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Static"] },
    "20224": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Live2D", "Static"] },
    "20225": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20226": { category: "Ordinary", rarity: 3, faction: 2, hull: 2, types: ["Static"] },
    "20227": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Live2D", "Static"] },
    "20228": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Static"] },
    "20229": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20230": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Live2D", "Static"] },
    "20231": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20232": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20233": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Dynamic", "Static"] },
    "20234": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Static"] },
    "20235": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Dynamic", "Static"] },
    "20236": { category: "Ordinary", rarity: 4, faction: 2, hull: 2, types: ["Dynamic", "Static"] },
    "20237": { category: "Ordinary", rarity: 5, faction: 2, hull: 2, types: ["Dynamic", "Static"] },
    "20238": { category: "Ordinary", rarity: 6, faction: 2, hull: 2, types: ["Dynamic"] },
    "20301": { category: "Ordinary", rarity: 4, faction: 2, hull: 3, types: ["Dynamic", "Static"] },
    "20302": { category: "Ordinary", rarity: 3, faction: 2, hull: 3, types: ["Static"] },
    "20303": { category: "Ordinary", rarity: 3, faction: 2, hull: 3, types: ["Static"] },
    "20304": { category: "Ordinary", rarity: 3, faction: 2, hull: 3, types: ["Static"] },
    "20305": { category: "Ordinary", rarity: 3, faction: 2, hull: 3, types: ["Static"] },
    "20306": { category: "Ordinary", rarity: 4, faction: 2, hull: 3, types: ["Static"] },
    "20307": { category: "Ordinary", rarity: 4, faction: 2, hull: 3, types: ["Static"] },
    "20308": { category: "Ordinary", rarity: 4, faction: 2, hull: 3, types: ["Static"] },
    "20309": { category: "Ordinary", rarity: 3, faction: 2, hull: 3, types: ["Static"] },
    "20310": { category: "Ordinary", rarity: 4, faction: 2, hull: 3, types: ["Static"] },
    "20313": { category: "Ordinary", rarity: 4, faction: 2, hull: 3, types: ["Live2D", "Static"] },
    "20314": { category: "Ordinary", rarity: 5, faction: 2, hull: 3, types: ["Static"] },
    "20401": { category: "Ordinary", rarity: 4, faction: 2, hull: 4, types: ["Static"] },
    "20402": { category: "Ordinary", rarity: 3, faction: 2, hull: 4, types: ["Static"] },
    "20403": { category: "Ordinary", rarity: 5, faction: 2, hull: 4, types: ["Dynamic", "Static"] },
    "20404": { category: "Ordinary", rarity: 4, faction: 2, hull: 4, types: ["Static"] },
    "20501": { category: "Ordinary", rarity: 4, faction: 2, hull: 5, types: ["Live2D", "Static"] },
    "20502": { category: "Ordinary", rarity: 5, faction: 2, hull: 5, types: ["Dynamic", "Static"] },
    "20503": { category: "Ordinary", rarity: 4, faction: 2, hull: 5, types: ["Static"] },
    "20504": { category: "Ordinary", rarity: 4, faction: 2, hull: 5, types: ["Static"] },
    "20505": { category: "Ordinary", rarity: 5, faction: 2, hull: 5, types: ["Static"] },
    "20506": { category: "Ordinary", rarity: 5, faction: 2, hull: 5, types: ["Static"] },
    "20507": { category: "Ordinary", rarity: 5, faction: 2, hull: 5, types: ["Dynamic", "Static"] },
    "20509": { category: "Ordinary", rarity: 5, faction: 2, hull: 5, types: ["Static"] },
    "20510": { category: "Ordinary", rarity: 4, faction: 2, hull: 5, types: ["Static"] },
    "20511": { category: "Ordinary", rarity: 4, faction: 2, hull: 5, types: ["Static"] },
    "20513": { category: "Ordinary", rarity: 6, faction: 2, hull: 5, types: ["Dynamic", "Live2D"] },
    "20514": { category: "Ordinary", rarity: 5, faction: 2, hull: 5, types: ["Static"] },
    "20516": { category: "Ordinary", rarity: 6, faction: 2, hull: 5, types: ["Dynamic", "Live2D"] },
    "20601": { category: "Ordinary", rarity: 2, faction: 2, hull: 6, types: ["Static"] },
    "20602": { category: "Ordinary", rarity: 4, faction: 2, hull: 6, types: ["Live2D", "Static"] },
    "20603": { category: "Ordinary", rarity: 4, faction: 2, hull: 6, types: ["Live2D", "Static"] },
    "20604": { category: "Ordinary", rarity: 5, faction: 2, hull: 6, types: ["Live2D", "Static"] },
    "20605": { category: "Ordinary", rarity: 4, faction: 2, hull: 6, types: ["Static"] },
    "20606": { category: "Ordinary", rarity: 5, faction: 2, hull: 6, types: ["Live2D", "Static"] },
    "20607": { category: "Ordinary", rarity: 5, faction: 2, hull: 6, types: ["Dynamic", "Live2D", "Static"] },
    "20608": { category: "Ordinary", rarity: 5, faction: 2, hull: 6, types: ["Static"] },
    "20701": { category: "Ordinary", rarity: 4, faction: 2, hull: 7, types: ["Static"] },
    "20702": { category: "Ordinary", rarity: 4, faction: 2, hull: 7, types: ["Live2D", "Static"] },
    "20703": { category: "Ordinary", rarity: 5, faction: 2, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "20704": { category: "Ordinary", rarity: 5, faction: 2, hull: 7, types: ["Static"] },
    "20705": { category: "Ordinary", rarity: 5, faction: 2, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "20706": { category: "Ordinary", rarity: 4, faction: 2, hull: 7, types: ["Live2D", "Static"] },
    "20707": { category: "Ordinary", rarity: 6, faction: 2, hull: 7, types: ["Dynamic", "Live2D"] },
    "20709": { category: "Ordinary", rarity: 4, faction: 2, hull: 7, types: ["Static"] },
    "20711": { category: "Ordinary", rarity: 5, faction: 2, hull: 7, types: ["Static"] },
    "20712": { category: "Ordinary", rarity: 5, faction: 2, hull: 7, types: ["Live2D", "Static"] },
    "20713": { category: "Ordinary", rarity: 4, faction: 2, hull: 7, types: ["Static"] },
    "20714": { category: "Ordinary", rarity: 5, faction: 2, hull: 7, types: ["Static"] },
    "21301": { category: "Ordinary", rarity: 4, faction: 2, hull: 13, types: ["Static"] },
    "21302": { category: "Ordinary", rarity: 4, faction: 2, hull: 13, types: ["Static"] },
    "21304": { category: "Ordinary", rarity: 4, faction: 2, hull: 13, types: ["Live2D", "Static"] },
    "29901": { category: "Research", rarity: 5, faction: 2, hull: 2, types: ["Static"] },
    "29902": { category: "Research", rarity: 5, faction: 2, hull: 5, types: ["Live2D", "Static"] },
    "29903": { category: "Research", rarity: 5, faction: 2, hull: 3, types: ["Live2D", "Static"] },
    "29904": { category: "Research", rarity: 6, faction: 2, hull: 3, types: ["Dynamic", "Static"] },
    "29905": { category: "Research", rarity: 6, faction: 2, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "29906": { category: "Research", rarity: 5, faction: 2, hull: 4, types: ["Static"] },
    "30101": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Live2D", "Static"] },
    "30102": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30104": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30105": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Live2D", "Static"] },
    "30109": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30110": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30111": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30112": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30113": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30114": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Dynamic", "Static"] },
    "30115": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30116": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Live2D", "Static"] },
    "30117": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30118": { category: "Ordinary", rarity: 2, faction: 3, hull: 1, types: ["Static"] },
    "30119": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Dynamic", "Static"] },
    "30120": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30121": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30123": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30124": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30125": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30126": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30127": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30128": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30129": { category: "Ordinary", rarity: 6, faction: 3, hull: 1, types: ["Dynamic", "Live2D", "Static"] },
    "30130": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30131": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30132": { category: "Ordinary", rarity: 2, faction: 3, hull: 1, types: ["Static"] },
    "30133": { category: "Ordinary", rarity: 2, faction: 3, hull: 1, types: ["Static"] },
    "30135": { category: "Ordinary", rarity: 2, faction: 3, hull: 1, types: ["Static"] },
    "30137": { category: "Ordinary", rarity: 2, faction: 3, hull: 1, types: ["Static"] },
    "30138": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30139": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30141": { category: "Ordinary", rarity: 2, faction: 3, hull: 1, types: ["Static"] },
    "30147": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30148": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30149": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Static"] },
    "30154": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30156": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30157": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30158": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30159": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30160": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30161": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30162": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30163": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30164": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30165": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30166": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30172": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30179": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30180": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30181": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30182": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30183": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30184": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Static"] },
    "30185": { category: "Ordinary", rarity: 3, faction: 3, hull: 1, types: ["Static"] },
    "30186": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Dynamic", "Live2D", "Static"] },
    "30188": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Static"] },
    "30189": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Live2D", "Static"] },
    "30190": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30191": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30192": { category: "Ordinary", rarity: 4, faction: 3, hull: 1, types: ["Static"] },
    "30194": { category: "Ordinary", rarity: 5, faction: 3, hull: 1, types: ["Static"] },
    "30201": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30204": { category: "Ordinary", rarity: 2, faction: 3, hull: 2, types: ["Static"] },
    "30205": { category: "Ordinary", rarity: 3, faction: 3, hull: 2, types: ["Static"] },
    "30206": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30207": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30208": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30209": { category: "Ordinary", rarity: 2, faction: 3, hull: 2, types: ["Static"] },
    "30210": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30211": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30212": { category: "Ordinary", rarity: 3, faction: 3, hull: 2, types: ["Static"] },
    "30213": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30214": { category: "Ordinary", rarity: 3, faction: 3, hull: 2, types: ["Static"] },
    "30220": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30221": { category: "Ordinary", rarity: 5, faction: 3, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "30223": { category: "Ordinary", rarity: 5, faction: 3, hull: 2, types: ["Live2D", "Static"] },
    "30224": { category: "Ordinary", rarity: 5, faction: 3, hull: 2, types: ["Static"] },
    "30225": { category: "Ordinary", rarity: 5, faction: 3, hull: 2, types: ["Live2D", "Static"] },
    "30226": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Dynamic", "Static"] },
    "30227": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30228": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Static"] },
    "30229": { category: "Ordinary", rarity: 4, faction: 3, hull: 2, types: ["Live2D", "Static"] },
    "30301": { category: "Ordinary", rarity: 2, faction: 3, hull: 3, types: ["Static"] },
    "30302": { category: "Ordinary", rarity: 2, faction: 3, hull: 3, types: ["Static"] },
    "30303": { category: "Ordinary", rarity: 2, faction: 3, hull: 3, types: ["Static"] },
    "30304": { category: "Ordinary", rarity: 2, faction: 3, hull: 3, types: ["Static"] },
    "30306": { category: "Ordinary", rarity: 5, faction: 3, hull: 3, types: ["Static"] },
    "30307": { category: "Ordinary", rarity: 3, faction: 3, hull: 3, types: ["Static"] },
    "30308": { category: "Ordinary", rarity: 3, faction: 3, hull: 3, types: ["Static"] },
    "30309": { category: "Ordinary", rarity: 4, faction: 3, hull: 3, types: ["Static"] },
    "30310": { category: "Ordinary", rarity: 4, faction: 3, hull: 3, types: ["Static"] },
    "30311": { category: "Ordinary", rarity: 5, faction: 3, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "30312": { category: "Ordinary", rarity: 5, faction: 3, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "30313": { category: "Ordinary", rarity: 5, faction: 3, hull: 3, types: ["Static"] },
    "30314": { category: "Ordinary", rarity: 5, faction: 3, hull: 3, types: ["Dynamic", "Static"] },
    "30317": { category: "Ordinary", rarity: 4, faction: 3, hull: 3, types: ["Static"] },
    "30318": { category: "Ordinary", rarity: 4, faction: 3, hull: 3, types: ["Static"] },
    "30319": { category: "Ordinary", rarity: 6, faction: 3, hull: 3, types: ["Dynamic", "Live2D"] },
    "30320": { category: "Ordinary", rarity: 5, faction: 3, hull: 3, types: ["Live2D", "Static"] },
    "30321": { category: "Ordinary", rarity: 4, faction: 3, hull: 3, types: ["Static"] },
    "30401": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Dynamic", "Static"] },
    "30402": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Static"] },
    "30403": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Static"] },
    "30404": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Static"] },
    "30405": { category: "Ordinary", rarity: 5, faction: 3, hull: 4, types: ["Live2D", "Static"] },
    "30406": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Static"] },
    "30407": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Static"] },
    "30408": { category: "Ordinary", rarity: 4, faction: 3, hull: 4, types: ["Static"] },
    "30409": { category: "Ordinary", rarity: 6, faction: 3, hull: 4, pair: ["304091", "304092"], types: ["DualForm", "Dynamic", "Live2D"] },
    "30501": { category: "Ordinary", rarity: 3, faction: 3, hull: 5, types: ["Static"] },
    "30502": { category: "Ordinary", rarity: 3, faction: 3, hull: 5, types: ["Static"] },
    "30503": { category: "Ordinary", rarity: 3, faction: 3, hull: 5, types: ["Static"] },
    "30504": { category: "Ordinary", rarity: 3, faction: 3, hull: 5, types: ["Static"] },
    "30505": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Dynamic", "Static"] },
    "30506": { category: "Ordinary", rarity: 4, faction: 3, hull: 5, types: ["Static"] },
    "30507": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Static"] },
    "30508": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Dynamic", "Static"] },
    "30510": { category: "Ordinary", rarity: 6, faction: 3, hull: 5, types: ["Dynamic", "Live2D", "Static"] },
    "30511": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Static"] },
    "30512": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Static"] },
    "30513": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Dynamic", "Live2D", "Static"] },
    "30514": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Live2D", "Static"] },
    "30516": { category: "Ordinary", rarity: 5, faction: 3, hull: 5, types: ["Live2D", "Static"] },
    "30517": { category: "Ordinary", rarity: 4, faction: 3, hull: 5, types: ["Static"] },
    "30601": { category: "Ordinary", rarity: 3, faction: 3, hull: 6, types: ["Static"] },
    "30602": { category: "Ordinary", rarity: 3, faction: 3, hull: 6, types: ["Static"] },
    "30603": { category: "Ordinary", rarity: 4, faction: 3, hull: 6, types: ["Static"] },
    "30604": { category: "Ordinary", rarity: 5, faction: 3, hull: 6, types: ["Static"] },
    "30605": { category: "Ordinary", rarity: 3, faction: 3, hull: 6, types: ["Static"] },
    "30606": { category: "Ordinary", rarity: 4, faction: 3, hull: 6, types: ["Static"] },
    "30607": { category: "Ordinary", rarity: 5, faction: 3, hull: 6, types: ["Live2D", "Static"] },
    "30608": { category: "Ordinary", rarity: 4, faction: 3, hull: 6, types: ["Static"] },
    "30609": { category: "Ordinary", rarity: 4, faction: 3, hull: 6, types: ["Static"] },
    "30701": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Live2D", "Static"] },
    "30702": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Static"] },
    "30703": { category: "Ordinary", rarity: 4, faction: 3, hull: 7, types: ["Static"] },
    "30704": { category: "Ordinary", rarity: 4, faction: 3, hull: 7, types: ["Static"] },
    "30705": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "30706": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Static"] },
    "30707": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Live2D", "Static"] },
    "30708": { category: "Ordinary", rarity: 6, faction: 3, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "30709": { category: "Ordinary", rarity: 4, faction: 3, hull: 7, types: ["Static"] },
    "30710": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Static"] },
    "30711": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Static"] },
    "30712": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Static"] },
    "30713": { category: "Ordinary", rarity: 4, faction: 3, hull: 7, types: ["Static"] },
    "30714": { category: "Ordinary", rarity: 4, faction: 3, hull: 7, types: ["Static"] },
    "30715": { category: "Ordinary", rarity: 6, faction: 3, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "30716": { category: "Ordinary", rarity: 6, faction: 3, hull: 7, types: ["Dynamic", "Live2D"] },
    "30717": { category: "Ordinary", rarity: 5, faction: 3, hull: 7, types: ["Dynamic", "Static"] },
    "30801": { category: "Ordinary", rarity: 5, faction: 3, hull: 8, types: ["Static"] },
    "30802": { category: "Ordinary", rarity: 4, faction: 3, hull: 8, types: ["Static"] },
    "30803": { category: "Ordinary", rarity: 4, faction: 3, hull: 8, types: ["Static"] },
    "30804": { category: "Ordinary", rarity: 4, faction: 3, hull: 8, types: ["Static"] },
    "30805": { category: "Ordinary", rarity: 4, faction: 3, hull: 8, types: ["Static"] },
    "30806": { category: "Ordinary", rarity: 5, faction: 3, hull: 8, types: ["Static"] },
    "31201": { category: "Ordinary", rarity: 5, faction: 3, hull: 12, types: ["Live2D", "Static"] },
    "31701": { category: "Ordinary", rarity: 5, faction: 3, hull: 17, types: ["Static"] },
    "31702": { category: "Ordinary", rarity: 6, faction: 3, hull: 17, types: ["Live2D", "Static"] },
    "31703": { category: "Ordinary", rarity: 5, faction: 3, hull: 17, types: ["Dynamic", "Static"] },
    "31901": { category: "Ordinary", rarity: 4, faction: 3, hull: 19, types: ["Dynamic", "Live2D", "Static"] },
    "39901": { category: "Research", rarity: 5, faction: 3, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "39902": { category: "Research", rarity: 5, faction: 3, hull: 5, types: ["Dynamic", "Static"] },
    "39903": { category: "Research", rarity: 5, faction: 3, hull: 1, types: ["Static"] },
    "39904": { category: "Research", rarity: 6, faction: 3, hull: 18, types: ["Dynamic", "Live2D"] },
    "39905": { category: "Research", rarity: 6, faction: 3, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "39906": { category: "Research", rarity: 5, faction: 3, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "39907": { category: "Research", rarity: 5, faction: 3, hull: 5, types: ["Dynamic", "Static"] },
    "39908": { category: "Research", rarity: 5, faction: 3, hull: 2, types: ["Static"] },
    "40101": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40102": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40109": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40111": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40113": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Live2D", "Static"] },
    "40114": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40115": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Dynamic", "Static"] },
    "40116": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40118": { category: "Ordinary", rarity: 3, faction: 4, hull: 1, types: ["Static"] },
    "40119": { category: "Ordinary", rarity: 3, faction: 4, hull: 1, types: ["Static"] },
    "40120": { category: "Ordinary", rarity: 2, faction: 4, hull: 1, types: ["Static"] },
    "40121": { category: "Ordinary", rarity: 2, faction: 4, hull: 1, types: ["Static"] },
    "40123": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Live2D", "Static"] },
    "40124": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40125": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40126": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40128": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40135": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40136": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40143": { category: "Ordinary", rarity: 4, faction: 4, hull: 1, types: ["Static"] },
    "40146": { category: "Ordinary", rarity: 5, faction: 4, hull: 1, types: ["Live2D", "Static"] },
    "40147": { category: "Ordinary", rarity: 5, faction: 4, hull: 1, types: ["Static"] },
    "40152": { category: "Ordinary", rarity: 6, faction: 4, hull: 1, types: ["Dynamic", "Static"] },
    "40199": { category: "Ordinary", rarity: 5, faction: 4, hull: 1, types: ["Dynamic", "Static"] },
    "40201": { category: "Ordinary", rarity: 2, faction: 4, hull: 2, types: ["Static"] },
    "40202": { category: "Ordinary", rarity: 2, faction: 4, hull: 2, types: ["Static"] },
    "40203": { category: "Ordinary", rarity: 2, faction: 4, hull: 2, types: ["Static"] },
    "40204": { category: "Ordinary", rarity: 3, faction: 4, hull: 2, types: ["Static"] },
    "40205": { category: "Ordinary", rarity: 4, faction: 4, hull: 2, types: ["Static"] },
    "40206": { category: "Ordinary", rarity: 5, faction: 4, hull: 2, types: ["Static"] },
    "40207": { category: "Ordinary", rarity: 5, faction: 4, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "40208": { category: "Ordinary", rarity: 4, faction: 4, hull: 2, types: ["Static"] },
    "40210": { category: "Ordinary", rarity: 5, faction: 4, hull: 2, types: ["Live2D", "Static"] },
    "40211": { category: "Ordinary", rarity: 5, faction: 4, hull: 2, types: ["Dynamic", "Static"] },
    "40301": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Static"] },
    "40302": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Static"] },
    "40303": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "40304": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Live2D", "Static"] },
    "40305": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Live2D", "Static"] },
    "40307": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Static"] },
    "40308": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Static"] },
    "40309": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Live2D", "Static"] },
    "40310": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "40311": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Dynamic", "Static"] },
    "40312": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Static"] },
    "40313": { category: "Ordinary", rarity: 4, faction: 4, hull: 3, types: ["Static"] },
    "40314": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Live2D", "Static"] },
    "40315": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Static"] },
    "40316": { category: "Ordinary", rarity: 4, faction: 4, hull: 18, types: ["Static"] },
    "40317": { category: "Ordinary", rarity: 5, faction: 4, hull: 3, types: ["Dynamic", "Static"] },
    "40401": { category: "Ordinary", rarity: 4, faction: 4, hull: 4, types: ["Static"] },
    "40402": { category: "Ordinary", rarity: 4, faction: 4, hull: 4, types: ["Live2D", "Static"] },
    "40403": { category: "Ordinary", rarity: 5, faction: 4, hull: 4, types: ["Static"] },
    "40404": { category: "Ordinary", rarity: 5, faction: 4, hull: 4, types: ["Live2D", "Static"] },
    "40405": { category: "Ordinary", rarity: 5, faction: 4, hull: 4, types: ["Static"] },
    "40406": { category: "Ordinary", rarity: 5, faction: 4, hull: 4, types: ["Dynamic", "Static"] },
    "40407": { category: "Ordinary", rarity: 5, faction: 4, hull: 4, types: ["Live2D", "Static"] },
    "40501": { category: "Ordinary", rarity: 5, faction: 4, hull: 5, types: ["Live2D", "Static"] },
    "40502": { category: "Ordinary", rarity: 5, faction: 4, hull: 5, types: ["Live2D", "Static"] },
    "40503": { category: "Ordinary", rarity: 6, faction: 4, hull: 5, types: ["Dynamic", "Live2D", "Static"] },
    "40504": { category: "Ordinary", rarity: 4, faction: 4, hull: 5, types: ["Static"] },
    "40505": { category: "Ordinary", rarity: 6, faction: 4, hull: 5, types: ["Dynamic"] },
    "40506": { category: "Ordinary", rarity: 4, faction: 4, hull: 5, types: ["Static"] },
    "40507": { category: "Ordinary", rarity: 6, faction: 4, hull: 5, types: ["Dynamic", "Live2D"] },
    "40601": { category: "Ordinary", rarity: 4, faction: 4, hull: 6, types: ["Live2D", "Static"] },
    "40602": { category: "Ordinary", rarity: 4, faction: 4, hull: 6, types: ["Live2D", "Static"] },
    "40603": { category: "Ordinary", rarity: 4, faction: 4, hull: 6, types: ["Static"] },
    "40701": { category: "Ordinary", rarity: 5, faction: 4, hull: 7, types: ["Live2D", "Static"] },
    "40702": { category: "Ordinary", rarity: 4, faction: 4, hull: 7, types: ["Static"] },
    "40703": { category: "Ordinary", rarity: 5, faction: 4, hull: 7, types: ["Live2D", "Static"] },
    "40704": { category: "Ordinary", rarity: 6, faction: 4, hull: 7, types: ["Dynamic", "Live2D"] },
    "40801": { category: "Ordinary", rarity: 5, faction: 4, hull: 8, types: ["Static"] },
    "40802": { category: "Ordinary", rarity: 5, faction: 4, hull: 8, types: ["Static"] },
    "40803": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40804": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40805": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40806": { category: "Ordinary", rarity: 5, faction: 4, hull: 8, types: ["Static"] },
    "40807": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40808": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40809": { category: "Ordinary", rarity: 5, faction: 4, hull: 8, types: ["Dynamic", "Static"] },
    "40810": { category: "Ordinary", rarity: 5, faction: 4, hull: 8, types: ["Static"] },
    "40811": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40812": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40813": { category: "Ordinary", rarity: 4, faction: 4, hull: 8, types: ["Static"] },
    "40814": { category: "Ordinary", rarity: 5, faction: 4, hull: 8, types: ["Static"] },
    "40815": { category: "Ordinary", rarity: 6, faction: 4, hull: 8, types: ["Dynamic", "Live2D"] },
    "49901": { category: "Research", rarity: 5, faction: 4, hull: 3, types: ["Live2D", "Static"] },
    "49902": { category: "Research", rarity: 6, faction: 4, hull: 5, pair: ["499023", "499024"], types: ["DualForm", "Dynamic", "Live2D", "Static"] },
    "49903": { category: "Research", rarity: 5, faction: 4, hull: 2, types: ["Live2D", "Static"] },
    "49904": { category: "Research", rarity: 5, faction: 4, hull: 4, types: ["Static"] },
    "49905": { category: "Research", rarity: 6, faction: 4, hull: 18, types: ["Dynamic", "Live2D"] },
    "49906": { category: "Research", rarity: 5, faction: 4, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "49907": { category: "Research", rarity: 5, faction: 4, hull: 4, types: ["Live2D", "Static"] },
    "49908": { category: "Research", rarity: 5, faction: 4, hull: 1, types: ["Static"] },
    "49909": { category: "Research", rarity: 6, faction: 4, hull: 3, types: ["Dynamic", "Live2D"] },
    "49910": { category: "Research", rarity: 6, faction: 4, hull: 5, types: ["Dynamic", "Live2D"] },
    "49911": { category: "Research", rarity: 6, faction: 4, hull: 7, types: ["Dynamic", "Static"] },
    "50101": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Static"] },
    "50102": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Static"] },
    "50103": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Static"] },
    "50104": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Live2D", "Static"] },
    "50105": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Live2D", "Static"] },
    "50106": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Dynamic", "Static"] },
    "50107": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Static"] },
    "50108": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Static"] },
    "50109": { category: "Ordinary", rarity: 4, faction: 5, hull: 1, types: ["Static"] },
    "50201": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Dynamic", "Static"] },
    "50202": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Live2D", "Static"] },
    "50203": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Live2D", "Static"] },
    "50204": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "50205": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Dynamic", "Live2D", "Static"] },
    "50207": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Static"] },
    "50208": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Static"] },
    "50209": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Live2D", "Static"] },
    "50210": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Live2D", "Static"] },
    "50212": { category: "Ordinary", rarity: 4, faction: 5, hull: 2, types: ["Dynamic", "Static"] },
    "50301": { category: "Ordinary", rarity: 5, faction: 5, hull: 3, pair: ["503011", "503012"], types: ["DualForm", "Dynamic", "Live2D", "Static"] },
    "50302": { category: "Ordinary", rarity: 5, faction: 5, hull: 3, types: ["Live2D", "Static"] },
    "50401": { category: "Ordinary", rarity: 5, faction: 5, hull: 4, types: ["Dynamic", "Static"] },
    "50601": { category: "Ordinary", rarity: 4, faction: 5, hull: 6, types: ["Static"] },
    "50602": { category: "Ordinary", rarity: 4, faction: 5, hull: 6, types: ["Dynamic", "Static"] },
    "51901": { category: "Ordinary", rarity: 4, faction: 5, hull: 19, types: ["Static"] },
    "59901": { category: "Research", rarity: 5, faction: 5, hull: 2, types: ["Dynamic", "Static"] },
    "60102": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60103": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60104": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60105": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60106": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60107": { category: "Ordinary", rarity: 5, faction: 6, hull: 1, types: ["Static"] },
    "60108": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60109": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60110": { category: "Ordinary", rarity: 5, faction: 6, hull: 1, types: ["Static"] },
    "60111": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60112": { category: "Ordinary", rarity: 4, faction: 6, hull: 1, types: ["Static"] },
    "60201": { category: "Ordinary", rarity: 5, faction: 6, hull: 2, types: ["Static"] },
    "60202": { category: "Ordinary", rarity: 5, faction: 6, hull: 2, types: ["Static"] },
    "60203": { category: "Ordinary", rarity: 4, faction: 6, hull: 2, types: ["Static"] },
    "60204": { category: "Ordinary", rarity: 4, faction: 6, hull: 2, types: ["Static"] },
    "60301": { category: "Ordinary", rarity: 3, faction: 6, hull: 3, types: ["Static"] },
    "60302": { category: "Ordinary", rarity: 5, faction: 6, hull: 3, types: ["Live2D", "Static"] },
    "60303": { category: "Ordinary", rarity: 5, faction: 6, hull: 3, types: ["Live2D", "Static"] },
    "60304": { category: "Ordinary", rarity: 4, faction: 6, hull: 3, types: ["Dynamic", "Static"] },
    "60305": { category: "Ordinary", rarity: 4, faction: 6, hull: 3, types: ["Static"] },
    "60306": { category: "Ordinary", rarity: 5, faction: 6, hull: 3, types: ["Dynamic", "Live2D", "Static"] },
    "60501": { category: "Ordinary", rarity: 5, faction: 6, hull: 5, types: ["Live2D", "Static"] },
    "60502": { category: "Ordinary", rarity: 5, faction: 6, hull: 5, types: ["Static"] },
    "60503": { category: "Ordinary", rarity: 5, faction: 6, hull: 5, types: ["Live2D", "Static"] },
    "60505": { category: "Ordinary", rarity: 3, faction: 6, hull: 5, types: ["Static"] },
    "60506": { category: "Ordinary", rarity: 4, faction: 6, hull: 5, types: ["Static"] },
    "60507": { category: "Ordinary", rarity: 4, faction: 6, hull: 5, types: ["Static"] },
    "60508": { category: "Ordinary", rarity: 6, faction: 6, hull: 5, types: ["Dynamic", "Live2D"] },
    "60509": { category: "Ordinary", rarity: 5, faction: 6, hull: 5, types: ["Dynamic", "Static"] },
    "60701": { category: "Ordinary", rarity: 5, faction: 6, hull: 7, types: ["Static"] },
    "60702": { category: "Ordinary", rarity: 5, faction: 6, hull: 7, types: ["Static"] },
    "60801": { category: "Ordinary", rarity: 4, faction: 6, hull: 8, types: ["Static"] },
    "60802": { category: "Ordinary", rarity: 5, faction: 6, hull: 8, types: ["Static"] },
    "60803": { category: "Ordinary", rarity: 5, faction: 6, hull: 8, types: ["Dynamic", "Static"] },
    "69901": { category: "Research", rarity: 5, faction: 6, hull: 5, types: ["Dynamic", "Static"] },
    "69902": { category: "Research", rarity: 6, faction: 6, hull: 3, types: ["Dynamic", "Live2D"] },
    "69903": { category: "Research", rarity: 5, faction: 6, hull: 1, types: ["Static"] },
    "70102": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Live2D", "Static"] },
    "70103": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Static"] },
    "70104": { category: "Ordinary", rarity: 5, faction: 7, hull: 1, types: ["Dynamic", "Static"] },
    "70105": { category: "Ordinary", rarity: 5, faction: 7, hull: 1, types: ["Static"] },
    "70106": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Static"] },
    "70107": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Static"] },
    "70108": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Static"] },
    "70109": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Static"] },
    "70110": { category: "Ordinary", rarity: 5, faction: 7, hull: 1, types: ["Static"] },
    "70111": { category: "Ordinary", rarity: 5, faction: 7, hull: 1, types: ["Static"] },
    "70112": { category: "Ordinary", rarity: 4, faction: 7, hull: 1, types: ["Static"] },
    "70113": { category: "Ordinary", rarity: 5, faction: 7, hull: 1, types: ["Static"] },
    "70201": { category: "Ordinary", rarity: 5, faction: 7, hull: 2, types: ["Static"] },
    "70202": { category: "Ordinary", rarity: 4, faction: 7, hull: 2, types: ["Static"] },
    "70203": { category: "Ordinary", rarity: 5, faction: 7, hull: 2, types: ["Static"] },
    "70204": { category: "Ordinary", rarity: 5, faction: 7, hull: 2, types: ["Live2D", "Static"] },
    "70205": { category: "Ordinary", rarity: 5, faction: 7, hull: 2, types: ["Static"] },
    "70206": { category: "Ordinary", rarity: 4, faction: 7, hull: 2, types: ["Dynamic", "Static"] },
    "70207": { category: "Ordinary", rarity: 5, faction: 7, hull: 2, types: ["Dynamic", "Static"] },
    "70208": { category: "Ordinary", rarity: 4, faction: 7, hull: 2, types: ["Static"] },
    "70209": { category: "Ordinary", rarity: 4, faction: 7, hull: 2, types: ["Dynamic", "Static"] },
    "70210": { category: "Ordinary", rarity: 4, faction: 7, hull: 2, types: ["Dynamic", "Static"] },
    "70213": { category: "Ordinary", rarity: 5, faction: 7, hull: 2, types: ["Live2D", "Static"] },
    "70301": { category: "Ordinary", rarity: 5, faction: 7, hull: 3, types: ["Dynamic", "Static"] },
    "70302": { category: "Ordinary", rarity: 5, faction: 7, hull: 3, types: ["Live2D", "Static"] },
    "70303": { category: "Ordinary", rarity: 6, faction: 7, hull: 3, types: ["Dynamic"] },
    "70501": { category: "Ordinary", rarity: 4, faction: 7, hull: 5, types: ["Static"] },
    "70502": { category: "Ordinary", rarity: 6, faction: 7, hull: 5, pair: ["705022", "705023"], types: ["DualForm", "Dynamic", "Live2D", "Static"] },
    "70504": { category: "Ordinary", rarity: 5, faction: 7, hull: 5, types: ["Static"] },
    "70505": { category: "Ordinary", rarity: 5, faction: 7, hull: 5, types: ["Static"] },
    "70506": { category: "Ordinary", rarity: 4, faction: 7, hull: 5, types: ["Dynamic", "Static"] },
    "70507": { category: "Ordinary", rarity: 4, faction: 7, hull: 5, types: ["Static"] },
    "70508": { category: "Ordinary", rarity: 4, faction: 7, hull: 5, types: ["Static"] },
    "70509": { category: "Ordinary", rarity: 5, faction: 7, hull: 5, types: ["Dynamic", "Static"] },
    "70510": { category: "Ordinary", rarity: 5, faction: 7, hull: 5, types: ["Dynamic", "Static"] },
    "70511": { category: "Ordinary", rarity: 4, faction: 7, hull: 5, types: ["Static"] },
    "70701": { category: "Ordinary", rarity: 5, faction: 7, hull: 7, types: ["Static"] },
    "71801": { category: "Ordinary", rarity: 6, faction: 7, hull: 18, types: ["Dynamic", "Live2D"] },
    "79901": { category: "Research", rarity: 5, faction: 7, hull: 7, types: ["Static"] },
    "79902": { category: "Research", rarity: 6, faction: 7, hull: 7, types: ["Dynamic", "Live2D"] },
    "79903": { category: "Research", rarity: 5, faction: 7, hull: 2, types: ["Static"] },
    "80101": { category: "Ordinary", rarity: 5, faction: 8, hull: 1, types: ["Static"] },
    "80102": { category: "Ordinary", rarity: 3, faction: 8, hull: 1, types: ["Static"] },
    "80103": { category: "Ordinary", rarity: 4, faction: 8, hull: 1, types: ["Static"] },
    "80104": { category: "Ordinary", rarity: 4, faction: 8, hull: 1, types: ["Static"] },
    "80105": { category: "Ordinary", rarity: 5, faction: 8, hull: 1, types: ["Static"] },
    "80106": { category: "Ordinary", rarity: 4, faction: 8, hull: 1, types: ["Dynamic", "Static"] },
    "80107": { category: "Ordinary", rarity: 5, faction: 8, hull: 1, types: ["Static"] },
    "80108": { category: "Ordinary", rarity: 4, faction: 8, hull: 1, types: ["Static"] },
    "80109": { category: "Ordinary", rarity: 4, faction: 8, hull: 1, types: ["Static"] },
    "80110": { category: "Ordinary", rarity: 6, faction: 8, hull: 1, pair: ["801101", "801102"], types: ["DualForm", "Dynamic", "Live2D"] },
    "80201": { category: "Ordinary", rarity: 4, faction: 8, hull: 2, types: ["Live2D", "Static"] },
    "80202": { category: "Ordinary", rarity: 5, faction: 8, hull: 2, types: ["Dynamic", "Static"] },
    "80203": { category: "Ordinary", rarity: 5, faction: 8, hull: 2, types: ["Dynamic", "Static"] },
    "80204": { category: "Ordinary", rarity: 4, faction: 8, hull: 2, types: ["Dynamic", "Static"] },
    "80205": { category: "Ordinary", rarity: 5, faction: 8, hull: 2, types: ["Dynamic", "Static"] },
    "80301": { category: "Ordinary", rarity: 4, faction: 8, hull: 3, types: ["Static"] },
    "80302": { category: "Ordinary", rarity: 5, faction: 8, hull: 3, types: ["Static"] },
    "80303": { category: "Ordinary", rarity: 4, faction: 8, hull: 3, types: ["Static"] },
    "80401": { category: "Ordinary", rarity: 5, faction: 8, hull: 4, types: ["Live2D", "Static"] },
    "80501": { category: "Ordinary", rarity: 5, faction: 8, hull: 5, types: ["Live2D", "Static"] },
    "80502": { category: "Ordinary", rarity: 4, faction: 8, hull: 5, types: ["Static"] },
    "80503": { category: "Ordinary", rarity: 6, faction: 8, hull: 5, types: ["Dynamic", "Live2D", "Static"] },
    "80504": { category: "Ordinary", rarity: 6, faction: 8, hull: 5, types: ["Dynamic", "Live2D"] },
    "80601": { category: "Ordinary", rarity: 5, faction: 8, hull: 6, types: ["Live2D", "Static"] },
    "80602": { category: "Ordinary", rarity: 5, faction: 8, hull: 6, types: ["Dynamic", "Static"] },
    "80701": { category: "Ordinary", rarity: 4, faction: 8, hull: 7, types: ["Static"] },
    "80702": { category: "Ordinary", rarity: 5, faction: 8, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "80801": { category: "Ordinary", rarity: 4, faction: 8, hull: 8, types: ["Live2D", "Static"] },
    "81801": { category: "Ordinary", rarity: 5, faction: 8, hull: 18, types: ["Live2D", "Static"] },
    "89901": { category: "Research", rarity: 5, faction: 8, hull: 3, types: ["Live2D", "Static"] },
    "89902": { category: "Research", rarity: 5, faction: 8, hull: 5, types: ["Static"] },
    "89903": { category: "Research", rarity: 6, faction: 8, hull: 18, types: ["Dynamic", "Live2D"] },
    "89904": { category: "Research", rarity: 5, faction: 8, hull: 2, types: ["Static"] },
    "89905": { category: "Research", rarity: 5, faction: 8, hull: 1, types: ["Static"] },
    "90101": { category: "Ordinary", rarity: 3, faction: 9, hull: 1, types: ["Static"] },
    "90102": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Static"] },
    "90103": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Static"] },
    "90104": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Dynamic", "Static"] },
    "90105": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Static"] },
    "90106": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Static"] },
    "90107": { category: "Ordinary", rarity: 6, faction: 9, hull: 1, pair: ["901073", "901074"], types: ["DualForm", "Dynamic", "Live2D"] },
    "90111": { category: "Ordinary", rarity: 5, faction: 9, hull: 1, types: ["Live2D", "Static"] },
    "90112": { category: "Ordinary", rarity: 5, faction: 9, hull: 1, types: ["Static"] },
    "90113": { category: "Ordinary", rarity: 5, faction: 9, hull: 1, types: ["Static"] },
    "90114": { category: "Ordinary", rarity: 5, faction: 9, hull: 1, types: ["Static"] },
    "90115": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Static"] },
    "90116": { category: "Ordinary", rarity: 4, faction: 9, hull: 1, types: ["Static"] },
    "90201": { category: "Ordinary", rarity: 4, faction: 9, hull: 2, types: ["Live2D", "Static"] },
    "90202": { category: "Ordinary", rarity: 5, faction: 9, hull: 2, types: ["Dynamic", "Static"] },
    "90301": { category: "Ordinary", rarity: 4, faction: 9, hull: 3, types: ["Static"] },
    "90302": { category: "Ordinary", rarity: 5, faction: 9, hull: 3, types: ["Static"] },
    "90303": { category: "Ordinary", rarity: 4, faction: 9, hull: 3, types: ["Static"] },
    "90401": { category: "Ordinary", rarity: 4, faction: 9, hull: 4, types: ["Live2D", "Static"] },
    "90402": { category: "Ordinary", rarity: 5, faction: 9, hull: 4, types: ["Live2D", "Static"] },
    "90501": { category: "Ordinary", rarity: 5, faction: 9, hull: 5, types: ["Live2D", "Static"] },
    "90502": { category: "Ordinary", rarity: 5, faction: 9, hull: 5, types: ["Live2D", "Static"] },
    "90503": { category: "Ordinary", rarity: 5, faction: 9, hull: 5, types: ["Static"] },
    "90701": { category: "Ordinary", rarity: 5, faction: 9, hull: 7, types: ["Dynamic", "Live2D", "Static"] },
    "960001": { category: "Ordinary", rarity: 5, faction: 96, hull: 22, types: ["Dynamic", "Static"] },
    "960002": { category: "Ordinary", rarity: 5, faction: 96, hull: 24, types: ["Static"] },
    "960003": { category: "Ordinary", rarity: 5, faction: 96, hull: 23, pair: ["9600032", "9600033"], types: ["DualForm", "Dynamic", "Live2D", "Static"] },
    "960004": { category: "Ordinary", rarity: 5, faction: 96, hull: 22, types: ["Static"] },
    "960005": { category: "Ordinary", rarity: 4, faction: 96, hull: 22, types: ["Dynamic", "Static"] },
    "960006": { category: "Ordinary", rarity: 4, faction: 96, hull: 23, types: ["Static"] },
    "960007": { category: "Ordinary", rarity: 5, faction: 96, hull: 24, types: ["Dynamic", "Live2D", "Static"] },
    "960008": { category: "Ordinary", rarity: 5, faction: 96, hull: 23, types: ["Static"] },
    "960009": { category: "Ordinary", rarity: 5, faction: 96, hull: 22, types: ["Dynamic", "Static"] },
    "960010": { category: "Ordinary", rarity: 4, faction: 96, hull: 23, types: ["Static"] },
    "960011": { category: "Ordinary", rarity: 4, faction: 96, hull: 22, types: ["Static"] },
    "960012": { category: "Ordinary", rarity: 5, faction: 96, hull: 24, types: ["Dynamic", "Live2D", "Static"] },
    "960013": { category: "Ordinary", rarity: 5, faction: 96, hull: 23, types: ["Dynamic", "Static"] },
    "960014": { category: "Ordinary", rarity: 5, faction: 96, hull: 24, types: ["Live2D", "Static"] },
    "960015": { category: "Ordinary", rarity: 4, faction: 96, hull: 23, types: ["Static"] },
    "960016": { category: "Ordinary", rarity: 4, faction: 96, hull: 22, types: ["Dynamic", "Static"] },
    "960017": { category: "Ordinary", rarity: 5, faction: 96, hull: 23, types: ["Live2D", "Static"] },
    "960018": { category: "Ordinary", rarity: 5, faction: 96, hull: 22, types: ["Dynamic", "Static"] },
    "960019": { category: "Ordinary", rarity: 5, faction: 96, hull: 24, types: ["Live2D", "Static"] },
    "960020": { category: "Ordinary", rarity: 4, faction: 96, hull: 23, types: ["Static"] },
    "960021": { category: "Ordinary", rarity: 4, faction: 96, hull: 24, types: ["Static"] },
    "970101": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970102": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970103": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970104": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970105": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970106": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970107": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970108": { category: "META", rarity: 5, faction: 97, hull: 1, types: ["Static"] },
    "970109": { category: "META", rarity: 5, faction: 97, hull: 1, types: ["Static"] },
    "970110": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970111": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970112": { category: "META", rarity: 5, faction: 97, hull: 1, types: ["Static"] },
    "970113": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970114": { category: "META", rarity: 4, faction: 97, hull: 1, types: ["Static"] },
    "970115": { category: "META", rarity: 5, faction: 97, hull: 1, types: ["Static"] },
    "970201": { category: "META", rarity: 5, faction: 97, hull: 2, types: ["Static"] },
    "970202": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970203": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970204": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970205": { category: "META", rarity: 5, faction: 97, hull: 2, types: ["Static"] },
    "970206": { category: "META", rarity: 5, faction: 97, hull: 2, types: ["Static"] },
    "970207": { category: "META", rarity: 5, faction: 97, hull: 2, types: ["Static"] },
    "970208": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970209": { category: "META", rarity: 5, faction: 97, hull: 2, types: ["Static"] },
    "970210": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970211": { category: "META", rarity: 5, faction: 97, hull: 2, types: ["Static"] },
    "970212": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970213": { category: "META", rarity: 4, faction: 97, hull: 2, types: ["Static"] },
    "970301": { category: "META", rarity: 4, faction: 97, hull: 3, types: ["Static"] },
    "970302": { category: "META", rarity: 5, faction: 97, hull: 3, types: ["Static"] },
    "970303": { category: "META", rarity: 4, faction: 97, hull: 3, types: ["Static"] },
    "970304": { category: "META", rarity: 5, faction: 97, hull: 3, types: ["Static"] },
    "970305": { category: "META", rarity: 5, faction: 97, hull: 3, types: ["Static"] },
    "970306": { category: "META", rarity: 4, faction: 97, hull: 3, types: ["Static"] },
    "970401": { category: "META", rarity: 5, faction: 97, hull: 4, types: ["Static"] },
    "970402": { category: "META", rarity: 5, faction: 97, hull: 4, types: ["Static"] },
    "970403": { category: "META", rarity: 5, faction: 97, hull: 4, types: ["Static"] },
    "970404": { category: "META", rarity: 5, faction: 97, hull: 4, types: ["Static"] },
    "970405": { category: "META", rarity: 5, faction: 97, hull: 4, types: ["Static"] },
    "970406": { category: "META", rarity: 4, faction: 97, hull: 4, types: ["Static"] },
    "970501": { category: "META", rarity: 4, faction: 97, hull: 5, types: ["Static"] },
    "970502": { category: "META", rarity: 4, faction: 97, hull: 5, types: ["Static"] },
    "970503": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970504": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970505": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970506": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970507": { category: "META", rarity: 4, faction: 97, hull: 5, types: ["Static"] },
    "970508": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970509": { category: "META", rarity: 4, faction: 97, hull: 5, types: ["Static"] },
    "970510": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970511": { category: "META", rarity: 5, faction: 97, hull: 5, types: ["Static"] },
    "970601": { category: "META", rarity: 4, faction: 97, hull: 6, types: ["Static"] },
    "970602": { category: "META", rarity: 4, faction: 97, hull: 6, types: ["Static"] },
    "970603": { category: "META", rarity: 4, faction: 97, hull: 6, types: ["Static"] },
    "970604": { category: "META", rarity: 4, faction: 97, hull: 6, types: ["Static"] },
    "970605": { category: "META", rarity: 5, faction: 97, hull: 6, types: ["Static"] },
    "970701": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970702": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970703": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970704": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970705": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970706": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970707": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970708": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970709": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970710": { category: "META", rarity: 5, faction: 97, hull: 7, types: ["Static"] },
    "970801": { category: "META", rarity: 5, faction: 97, hull: 8, types: ["Static"] },
    "971201": { category: "META", rarity: 4, faction: 97, hull: 12, types: ["Static"] },
    "971301": { category: "META", rarity: 4, faction: 97, hull: 13, types: ["Static"] },
    "990001": { category: "Special", types: ["Dynamic"] },
    "990002": { category: "Special", types: ["Dynamic"] },
    "990003": { category: "Special", types: ["Dynamic"] },
    "99901": { category: "Research", rarity: 5, faction: 9, hull: 5, types: ["Static"] },
    "99902": { category: "Research", rarity: 5, faction: 9, hull: 5, types: ["Static"] }
  };

  // src/viewer/dock-state.ts
  var dockSearchLimit = 256;
  var sorts = ["default", "rarity", "jp", "en", "id", "faction", "hull", "count"];
  function readDockState(raw, options) {
    let saved;
    try {
      saved = JSON.parse(raw ?? "null");
    } catch {
    }
    if (!saved || saved.version !== 1) saved = {};
    const filters = /* @__PURE__ */ new Map();
    const unavailable = /* @__PURE__ */ new Map();
    if (saved.filters && typeof saved.filters === "object" && !Array.isArray(saved.filters)) {
      for (const [key, values] of Object.entries(saved.filters).slice(0, 32)) {
        if (!key || key.length > 64 || !Array.isArray(values)) continue;
        const allowed = options.get(key);
        for (const value of values.slice(0, 128)) {
          if (typeof value !== "string" || !value || value.length > 64) continue;
          if (allowed?.has(value)) {
            const facet = key;
            if (!filters.has(facet)) filters.set(facet, /* @__PURE__ */ new Set());
            filters.get(facet).add(value);
          } else {
            if (!unavailable.has(key)) unavailable.set(key, /* @__PURE__ */ new Set());
            unavailable.get(key).add(value);
          }
        }
      }
    }
    const knownSort = sorts.includes(saved.sort);
    const anchor = saved.anchor;
    return {
      text: typeof saved.text === "string" ? saved.text.replace(/\0/g, "").slice(0, dockSearchLimit) : "",
      filters,
      unavailable,
      sort: knownSort ? saved.sort : "default",
      descending: knownSort && saved.descending === true,
      panelOpen: saved.panelOpen === true,
      anchor: anchor && typeof anchor.shipId === "string" && /^[0-9]{1,32}$/.test(anchor.shipId) && Number.isInteger(anchor.offset) && Math.abs(anchor.offset) <= 1e5 ? anchor : null
    };
  }

  // src/viewer/dock-search.ts
  var snapshot = dock_search_data_default;
  var handbook = dock_facets_default;
  var groups = {
    rarity: "Rarity",
    category: "Ship type",
    faction: "Faction",
    hull: "Ship class",
    types: "Known skins",
    local: "Local models",
    favorite: "Favorites",
    preferred: "Preferred skin"
  };
  var labels = {
    faction: {
      1: "Eagle Union",
      2: "Royal Navy",
      3: "Sakura Empire",
      4: "Iron Blood",
      5: "Dragon Empery",
      6: "Sardegna Empire",
      7: "Northern Parliament",
      8: "Iris Libre",
      9: "Vichya Dominion",
      11: "Tulipa",
      12: "Liga de Pedrer\xEDa",
      96: "Tempesta",
      97: "META",
      98: "Bulin",
      101: "Neptune",
      103: "Utawarerumono",
      104: "Kizuna AI",
      105: "hololive",
      106: "Venus Vacation",
      107: "The Idolmaster",
      108: "SSSS",
      109: "Atelier Ryza",
      110: "Senran Kagura",
      111: "To LOVE-Ru",
      112: "BLACK\u2605ROCK SHOOTER",
      113: "Atelier Yumia",
      114: "DanMachi",
      115: "Date A Live",
      117: "NieR:Automata",
      118: "2.5 Dimensional Seduction"
    },
    hull: {
      1: "Destroyer",
      2: "Light cruiser",
      3: "Heavy cruiser",
      4: "Battlecruiser",
      5: "Battleship",
      6: "Light carrier",
      7: "Aircraft carrier",
      8: "Submarine",
      10: "Aviation battleship",
      12: "Repair",
      13: "Monitor",
      17: "Aviation submarine",
      18: "Large cruiser",
      19: "Munition ship",
      22: "Sailing frigate (submarine)",
      23: "Sailing frigate (vanguard)",
      24: "Sailing frigate (main)"
    }
  };
  function favorites() {
    try {
      const folders = JSON.parse(preferences.getItem("favoriteSkins") || "[]");
      if (Array.isArray(folders)) return new Set(folders);
    } catch {
    }
    return /* @__PURE__ */ new Set();
  }
  async function readLocalModels(packages, models) {
    if (!document.getElementById("dockFilters")) return {};
    try {
      const response = await fetch("./reports/dock-local-models.json", { cache: "no-store" });
      if (!response.ok) return {};
      const report2 = await response.json();
      const age = Date.now() - report2.generatedAt;
      if (report2.version !== 1 || !Number.isSafeInteger(report2.generatedAt) || age < 0 || age > 30 * 864e5) return {};
      const layers = new Map(models.map((model) => [model.folder, model.layers]));
      const expected = packages.map(({ shipId: shipId2, skinId: skinId2, folder, mode }) => [shipId2, skinId2, folder, mode, layers.get(folder)]);
      if (JSON.stringify(report2.bindings) !== JSON.stringify(expected)) return {};
      if (packages.every((pkg) => typeof report2.results?.[pkg.folder] === "boolean")) return report2.results;
    } catch {
    }
    return {};
  }
  function bindDockSearch(grid, repository, names, models, packages, audit, resetDensity, shipAliases) {
    const input = document.getElementById("dockSearch");
    if (!input) return;
    const clear = document.getElementById("dockSearchClear");
    const count = document.getElementById("dockMatchCount");
    const empty = document.getElementById("dockNoResults");
    const toggle = document.getElementById("dockFiltersToggle");
    const panel = document.getElementById("dockFilters");
    const chips = document.getElementById("dockChips");
    const sort = document.getElementById("dockSort");
    const direction = document.getElementById("dockDirection");
    const resetFilters = document.getElementById("dockResetFilters");
    const resetDock = document.getElementById("dockReset");
    const dock = document.getElementById("dockView");
    const aliases = /* @__PURE__ */ new Map();
    for (const model of models) {
      for (const row of model.jpSkins ?? []) {
        const id = row.legacyJP?.skinId;
        if (id) aliases.set(row.shipId, [...aliases.get(row.shipId) ?? [], id]);
      }
    }
    const installed = /* @__PURE__ */ new Map();
    for (const row of packages) installed.set(row.shipId, [...installed.get(row.shipId) ?? [], row]);
    const cards = new Map(Array.from(grid.children, (el) => {
      const card = el;
      return [card.dataset.shipId, card];
    }));
    const rows = Array.from(cards, ([shipId2, card]) => {
      const ship = repository.getShip(shipId2);
      const extra = snapshot[shipId2];
      const facts = handbook[shipId2];
      const jp = names[shipId2] || card.querySelector(".dock-card-name")?.textContent || ship?.name;
      const skinIds = /* @__PURE__ */ new Set([...ship?.skins.map((skin) => String(skin.skinId)) ?? [], ...extra?.skins ?? []]);
      const local = /* @__PURE__ */ new Set();
      const types = new Set(facts?.types);
      const verified = /* @__PURE__ */ new Set();
      for (const pkg of installed.get(shipId2) ?? []) {
        const type = pkg.mode === "spine" ? "Dynamic" : "Live2D";
        types.add(type);
        if (audit[pkg.folder] === true) {
          verified.add(pkg.skinId);
          local.add(type);
        } else if (audit[pkg.folder] !== false) local.add("Unknown");
      }
      if (facts?.pair?.every((id) => verified.has(id))) local.add("DualForm");
      if (!local.size) local.add("None");
      return {
        ...facts,
        shipId: shipId2,
        jp,
        en: extra?.en || void 0,
        names: [jp, extra?.en],
        skinIds: [...skinIds, ...aliases.get(shipId2) ?? []],
        count: skinIds.size - (facts?.pair?.every((id) => skinIds.has(id)) ? 1 : 0),
        types: [...types],
        local: [...local],
        favorite: false,
        preferred: false
      };
    });
    const query = createDockQuery(rows);
    const optionsByFacet = new Map(Object.keys(groups).map((key) => [
      key,
      new Set(key === "rarity" ? rarityOptions : key === "favorite" || key === "preferred" ? ["Yes", "No"] : rows.flatMap((row) => facetValues(row, key)))
    ]));
    const restored = readDockState(preferences.getItem("dockState"), optionsByFacet);
    const state = restored;
    const unavailable = restored.unavailable;
    let anchor = restored.anchor;
    let pendingInput = false;
    let inputTimer;
    let scrollTimer;
    let lastScrollTop = dock.scrollTop;
    const listeners = new AbortController();
    const signal = listeners.signal;
    const notice = document.createElement("small");
    notice.setAttribute("role", "status");
    notice.textContent = "Some saved filters are unavailable. They will apply when their options return.";
    function persist() {
      clearTimeout(inputTimer);
      pendingInput = false;
      const selected = new Map([...unavailable].map(([key, values]) => [key, [...values]]));
      for (const [key, values] of state.filters) selected.set(key, [...selected.get(key) ?? [], ...values]);
      preferences.setItem("dockState", JSON.stringify({
        version: 1,
        text: state.text,
        filters: Object.fromEntries(selected),
        sort: state.sort,
        descending: state.descending,
        panelOpen: !panel.hidden,
        anchor
      }));
    }
    function saveScroll() {
      clearTimeout(scrollTimer);
      if (dock.hidden || !dock.clientHeight || dock.scrollTop === lastScrollTop) return;
      lastScrollTop = dock.scrollTop;
      anchor = null;
      if (dock.scrollTop > 0) {
        const top = dock.getBoundingClientRect().top + dock.clientTop;
        const bottom = top + dock.clientHeight;
        for (const element of grid.children) {
          const card = element;
          if (card.hidden) continue;
          const rect = card.getBoundingClientRect();
          if (rect.bottom > top && rect.top < bottom) {
            anchor = { shipId: card.dataset.shipId, offset: Math.round(rect.top - top) };
            break;
          }
        }
      }
      persist();
    }
    function restoreScroll() {
      clearTimeout(scrollTimer);
      if (dock.hidden || !dock.clientHeight) return;
      const card = anchor && (cards.get(anchor.shipId) ?? cards.get(shipAliases.get(anchor.shipId) ?? ""));
      if (anchor && card && !card.hidden) {
        const top = dock.getBoundingClientRect().top + dock.clientTop;
        const rect = card.getBoundingClientRect();
        const offset = Math.max(1 - rect.height, Math.min(anchor.offset, dock.clientHeight - 1));
        dock.scrollTop += rect.top - top - offset;
      } else dock.scrollTop = 0;
      lastScrollTop = dock.scrollTop;
    }
    function startAtTop() {
      anchor = null;
      restoreScroll();
    }
    function flushDock() {
      saveScroll();
      if (pendingInput) persist();
    }
    function setPanel(open) {
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    let lastOrder = "default";
    let lastDirection = false;
    const apply = () => {
      const { ordered, matches } = query(state);
      if (lastOrder !== state.sort || lastDirection !== state.descending) {
        const fragment = document.createDocumentFragment();
        for (const { row } of ordered) fragment.append(cards.get(row.shipId));
        grid.append(fragment);
        lastOrder = state.sort;
        lastDirection = state.descending;
      }
      for (const [id, card] of cards) {
        const hidden = !matches.has(id);
        if (card.hidden !== hidden) card.hidden = hidden;
      }
      count.textContent = matches.size + " / " + cards.size;
      empty.hidden = matches.size !== 0;
      clear.disabled = !input.value;
    };
    const buttons = /* @__PURE__ */ new Map();
    function updateControls() {
      chips.replaceChildren();
      for (const [button, [key, value]] of buttons) {
        const active = state.filters.get(key)?.has(value) ?? false;
        button.setAttribute("aria-pressed", String(active));
        if (!active) continue;
        const chip = document.createElement("button");
        chip.textContent = groups[key] + " \xB7 " + button.textContent + " \xD7";
        chip.onclick = () => button.click();
        chips.append(chip);
      }
      toggle.textContent = "Filters (" + chips.childElementCount + ")";
      direction.textContent = state.descending ? "\u2193" : "\u2191";
      direction.setAttribute("aria-pressed", String(state.descending));
      resetFilters.disabled = !state.filters.size && !unavailable.size;
      notice.hidden = !unavailable.size;
      apply();
    }
    panel.replaceChildren();
    for (const key of Object.keys(groups)) {
      const line = document.createElement("div");
      line.className = "dock-options";
      line.setAttribute("role", "group");
      line.setAttribute("aria-label", groups[key]);
      const header = document.createElement("strong");
      header.textContent = groups[key];
      const options = document.createElement("div");
      const values = [...optionsByFacet.get(key)];
      if (!["rarity", "favorite", "preferred"].includes(key)) values.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
      for (const value of values) {
        const button = document.createElement("button");
        button.dataset.facet = key;
        button.dataset.value = value;
        button.textContent = labels[key]?.[value] ?? value;
        buttons.set(button, [key, value]);
        button.onclick = () => {
          const choices = state.filters.get(key) ?? /* @__PURE__ */ new Set();
          if (!choices.delete(value)) choices.add(value);
          if (choices.size) state.filters.set(key, choices);
          else state.filters.delete(key);
          updateControls();
          startAtTop();
          persist();
        };
        options.append(button);
      }
      if (key === "local" && values.includes("Unknown")) {
        const notice2 = document.createElement("small");
        notice2.textContent = "Local models unverified. Refresh with node tools/dock-local-models.cjs";
        options.append(notice2);
      }
      line.append(header, options);
      panel.append(line);
    }
    panel.append(notice);
    const queryChanged = () => {
      apply();
      startAtTop();
      persist();
    };
    toggle.onclick = () => {
      saveScroll();
      setPanel(Boolean(panel.hidden));
      restoreScroll();
      persist();
    };
    sort.onchange = () => {
      state.sort = sort.value;
      queryChanged();
    };
    direction.onclick = () => {
      state.descending = !state.descending;
      updateControls();
      startAtTop();
      persist();
    };
    const clearFilters = () => {
      state.filters.clear();
      unavailable.clear();
    };
    resetFilters.onclick = () => {
      clearFilters();
      updateControls();
      startAtTop();
      persist();
    };
    resetDock.onclick = () => {
      clearTimeout(inputTimer);
      pendingInput = false;
      state.text = input.value = "";
      clearFilters();
      state.sort = "default";
      sort.value = state.sort;
      state.descending = false;
      setPanel(false);
      resetDensity();
      updateControls();
      startAtTop();
      preferences.removeItem("dockState");
    };
    input.maxLength = dockSearchLimit;
    input.value = state.text;
    sort.value = state.sort;
    setPanel(restored.panelOpen);
    resetDock.disabled = false;
    input.disabled = false;
    input.oninput = () => {
      state.text = input.value = input.value.replace(/\0/g, "").slice(0, dockSearchLimit);
      apply();
      startAtTop();
      pendingInput = true;
      clearTimeout(inputTimer);
      inputTimer = setTimeout(persist, 250);
    };
    clear.onclick = () => {
      state.text = input.value = "";
      queryChanged();
      input.focus();
    };
    const refresh = (initial = false) => {
      const saved = favorites();
      for (const row of rows) {
        row.favorite = installed.get(row.shipId)?.some((pkg) => saved.has(pkg.folder)) ?? false;
        row.preferred = ["viewerDefaultSkin_", "dockPortrait_"].some((prefix) => row.skinIds.includes(preferences.getItem(prefix + row.shipId) ?? ""));
      }
      if (!initial && (state.filters.has("favorite") || state.filters.has("preferred"))) apply();
    };
    refresh(true);
    updateControls();
    restoreScroll();
    dock.addEventListener("scroll", () => {
      clearTimeout(scrollTimer);
      if (dock.scrollTop !== lastScrollTop) scrollTimer = setTimeout(saveScroll, 250);
    }, { signal, passive: true });
    window.addEventListener("pagehide", flushDock, { capture: true, signal });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushDock();
    }, { capture: true, signal });
    return {
      refresh,
      restoreScroll,
      saveScroll: flushDock,
      dispose() {
        flushDock();
        clearTimeout(scrollTimer);
        listeners.abort();
      }
    };
  }

  // src/viewer/foundation.ts
  if (typeof window !== "undefined" && typeof PIXI !== "undefined") window.PIXI = PIXI;
  var CONFIRMED_DUALFORM_PAIRS = {
    "30409": { cubismSkinId: "304091", spineSkinId: "304092" },
    "50301": { cubismSkinId: "503011", spineSkinId: "503012" },
    "70502": { cubismSkinId: "705022", spineSkinId: "705023" },
    "80110": { cubismSkinId: "801101", spineSkinId: "801102" },
    "90107": { cubismSkinId: "901073", spineSkinId: "901074" },
    "49902": { cubismSkinId: "499023", spineSkinId: "499024" }
  };
  var DUALFORM_MODES = /* @__PURE__ */ new Set(["static", "live2d", "spine"]);
  if (typeof PIXI !== "undefined") {
    if (!PIXI.utils.url) PIXI.utils.url = {};
    if (!PIXI.utils.url.resolve) {
      PIXI.utils.url.resolve = function(from, to) {
        return new URL(to, new URL(from, window.location.href)).href;
      };
    }
  }
  if (typeof window !== "undefined" && window.Live2DCubismCore && !Live2DCubismCore.Drawables.prototype.isInvertedMask) {
    Live2DCubismCore.Drawables.prototype.isInvertedMask = function(index) {
      return (this.constantFlags[index] & 8) !== 0;
    };
  }
  function smoothDamp(current, target, velocity, smoothTime, deltaTime) {
    if (smoothTime <= 0) return { value: target, velocity: 0 };
    const omega = 2 / smoothTime;
    const x = omega * deltaTime;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = current - target;
    const temp = (velocity + omega * change) * deltaTime;
    const newVel = (velocity - omega * temp) * exp;
    return { value: target + (change + temp) * exp, velocity: newVel };
  }
  function applyParaRangeFocus(x, y, paraRange) {
    const base = [
      ["ParamEyeBallX", x],
      ["ParamEyeBallY", y],
      ["ParamAngleX", x * 30],
      ["ParamAngleY", y * 30],
      ["ParamAngleZ", x * y * -30],
      ["ParamBodyAngleX", x * 10]
    ];
    if (!paraRange) return base;
    return base.map(([id, val]) => {
      const bounds = paraRange[id];
      return Array.isArray(bounds) && bounds.length >= 2 ? [id, Math.min(Math.max(val, bounds[0]), bounds[1])] : [id, val];
    });
  }
  var QUOTE_BUTTONS = [
    { label: "Receive", motion: "get" },
    { label: "Log in", motion: "login" },
    { label: "View details", motion: "detail" },
    { label: "Main screen 1", motion: "main_1" },
    { label: "Main screen 2", motion: "main_2" },
    { label: "Main screen 3", motion: "main_3" },
    { label: "Normal touch", motion: "touch_body" },
    { label: "Special touch", motion: "touch_special" },
    { label: "Rub", motion: "touch_head" },
    { label: "Mission reminder", motion: "mission" },
    { label: "Mission complete", motion: "mission_complete" },
    { label: "Mail reminder", motion: "mail" },
    { label: "Return to port", motion: "home" },
    { label: "Upset", motion: "feeling1" },
    { label: "Stranger", motion: "feeling2" },
    { label: "Friendly", motion: "feeling3" },
    { label: "Crush", motion: "feeling4" },
    { label: "Love", motion: "feeling5" },
    { label: "Promise", motion: "wedding" },
    { label: "Commission complete", motion: "expedition" },
    { label: "Enhancing complete", motion: "upgrade" },
    { label: "Flagship fight", motion: "battle" },
    { label: "Victory", motion: "mvp" },
    { label: "Defeat", motion: "lose" },
    { label: "Skills", motion: "skill" },
    { label: "Low HP", motion: "hp_warning" },
    { label: "Present", motion: "gift" }
  ];
  var charData = globalThis.window?.viewerRuntimeData?.charData || {};
  var backgroundData = globalThis.window?.viewerRuntimeData?.backgroundData || [];
  function selectBG(id) {
    const img = document.getElementById("backgroundImage") || document.querySelector(".backgroundimage") || document.querySelector("#backgroundImagePosition img");
    if (!img) return;
    if (id) {
      img.src = "./assets/bg/" + id;
      img.setAttribute("alt", id);
      img.style.display = "block";
    } else {
      img.removeAttribute("src");
      img.style.display = "none";
    }
  }
  function reloadAnimation() {
    location.reload();
  }

  // src/domain/contracts.ts
  var CatalogValidationError = class extends Error {
    constructor(diagnostics) {
      super(diagnostics.map((item) => `${item.path}: ${item.message}`).join("\n"));
      __publicField(this, "diagnostics", diagnostics);
      this.name = "CatalogValidationError";
    }
  };
  function shipId(value) {
    if (!value) throw new TypeError("shipId must not be empty");
    return value;
  }
  function skinId(value) {
    if (!value) throw new TypeError("skinId must not be empty");
    return value;
  }
  function skinRefKey(ref) {
    return JSON.stringify([ref.shipId, ref.skinId]);
  }
  function immutable(value) {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) immutable(child);
    }
    return value;
  }

  // src/domain/legacy-catalogs.ts
  function isObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function requiredString(value, path, diagnostics) {
    if (typeof value !== "string" || value.length === 0) {
      diagnostics.push({ path, code: "required-string", message: "expected a non-empty string" });
      return void 0;
    }
    return value;
  }
  function optionalString(value, path, diagnostics) {
    if (value === void 0 || value === null) return void 0;
    if (typeof value !== "string") {
      diagnostics.push({ path, code: "optional-string", message: "expected a string when present" });
      return void 0;
    }
    return value;
  }
  function optionalBoolean(value, path, diagnostics) {
    if (value === void 0 || value === null) return void 0;
    if (typeof value !== "boolean") {
      diagnostics.push({ path, code: "optional-boolean", message: "expected a boolean when present" });
      return void 0;
    }
    return value;
  }
  function optionalProvenance(sourceSystem, sourceRecordId, sourceRevision) {
    return immutable([{
      sourceSystem,
      ...sourceRecordId ? { sourceRecordId } : {},
      ...sourceRevision ? { sourceRevision } : {},
      verificationStatus: "unverified"
    }]);
  }
  function makeResource(type, role, availability, location2, sourceIds, provenance, capabilities = [], locale) {
    return immutable({
      type,
      role,
      availability,
      ...location2 ? { location: location2 } : {},
      ...locale ? { locale } : {},
      capabilities,
      sourceIds,
      provenance
    });
  }
  function availabilityFromLegacyFlag(flag, location2) {
    if (flag === false) return "missing";
    if (flag === true && location2) return "available";
    if (flag === true) return "partial";
    return "unknown";
  }
  function freezeSkin(ship, skin, name, resources, provenance, sourceIdentities = []) {
    return immutable({
      shipId: ship,
      skinId: skin,
      ...name !== void 0 ? { name } : {},
      sourceIdentities,
      resources,
      provenance
    });
  }
  function finish(diagnostics, value) {
    if (diagnostics.length) throw new CatalogValidationError(immutable(diagnostics));
    return immutable(value);
  }
  function adaptStaticSkinCatalog(input) {
    const diagnostics = [];
    if (!isObject(input)) throw new CatalogValidationError([{ path: "$", code: "object", message: "expected a catalog object" }]);
    if (!Array.isArray(input.ships)) throw new CatalogValidationError([{ path: "ships", code: "array", message: "expected an array" }]);
    if (input.schemaVersion !== void 0 && (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1)) {
      diagnostics.push({ path: "schemaVersion", code: "positive-integer", message: "expected a positive integer when present" });
    }
    if (input.source !== void 0 && !isObject(input.source)) diagnostics.push({ path: "source", code: "object", message: "expected an object when present" });
    const seenShips = /* @__PURE__ */ new Set();
    const ships = [];
    input.ships.forEach((rawShip, shipIndex) => {
      const path = `ships[${shipIndex}]`;
      if (!isObject(rawShip)) {
        diagnostics.push({ path, code: "object", message: "expected a ship object" });
        return;
      }
      const rawShipId = requiredString(rawShip.shipId, `${path}.shipId`, diagnostics);
      const name = optionalString(rawShip.name, `${path}.name`, diagnostics);
      if (!Array.isArray(rawShip.skins)) diagnostics.push({ path: `${path}.skins`, code: "array", message: "expected an array" });
      if (!rawShipId || !Array.isArray(rawShip.skins)) return;
      if (seenShips.has(rawShipId)) diagnostics.push({ path: `${path}.shipId`, code: "duplicate-ship", message: `duplicate shipId ${rawShipId}` });
      seenShips.add(rawShipId);
      const id = shipId(rawShipId);
      const seenSkins = /* @__PURE__ */ new Set();
      const skins = [];
      rawShip.skins.forEach((rawSkin, skinIndex) => {
        const skinPath = `${path}.skins[${skinIndex}]`;
        if (!isObject(rawSkin)) {
          diagnostics.push({ path: skinPath, code: "object", message: "expected a skin object" });
          return;
        }
        const rawSkinId = requiredString(rawSkin.skinId, `${skinPath}.skinId`, diagnostics);
        const skinName = optionalString(rawSkin.name, `${skinPath}.name`, diagnostics);
        const sourceSkinIds = [];
        if (rawSkin.sourceSkinIds !== void 0) {
          if (!Array.isArray(rawSkin.sourceSkinIds)) {
            diagnostics.push({ path: `${skinPath}.sourceSkinIds`, code: "array", message: "expected an array when present" });
          } else {
            rawSkin.sourceSkinIds.forEach((sourceId, sourceIndex) => {
              const value = requiredString(sourceId, `${skinPath}.sourceSkinIds[${sourceIndex}]`, diagnostics);
              if (value) sourceSkinIds.push(value);
            });
          }
        }
        if (!rawSkinId) return;
        if (seenSkins.has(rawSkinId)) diagnostics.push({ path: `${skinPath}.skinId`, code: "duplicate-skin", message: `duplicate skin identity (${rawShipId}, ${rawSkinId})` });
        seenSkins.add(rawSkinId);
        const provenance = optionalProvenance("static-skin-catalog", `${rawShipId}/${rawSkinId}`, typeof input.source === "object" && input.source !== null && typeof input.source.revision === "string" ? input.source.revision : void 0);
        const resources = [];
        const painting = optionalString(rawSkin.painting, `${skinPath}.painting`, diagnostics);
        const animationPrefab = optionalString(rawSkin.animationPrefab, `${skinPath}.animationPrefab`, diagnostics);
        const kind = optionalString(rawSkin.kind, `${skinPath}.kind`, diagnostics);
        const imagePath = optionalString(rawSkin.imagePath, `${skinPath}.imagePath`, diagnostics);
        const imageAvailable = optionalBoolean(rawSkin.imageAvailable, `${skinPath}.imageAvailable`, diagnostics);
        if (painting !== void 0 || imagePath !== void 0 || imageAvailable !== void 0) {
          resources.push(makeResource("image", "painting", availabilityFromLegacyFlag(imageAvailable, imagePath), imagePath, painting ? { painting } : {}, provenance, ["static-display"]));
        }
        if (animationPrefab !== void 0) {
          resources.push(makeResource(kind === "live2d" ? "cubism" : "animation", "model", "unknown", void 0, { animationPrefab }, provenance, ["animated"]));
        }
        const portraitPath = optionalString(rawSkin.dockPortraitPath, `${skinPath}.dockPortraitPath`, diagnostics);
        const portraitAvailable = optionalBoolean(rawSkin.dockPortraitAvailable, `${skinPath}.dockPortraitAvailable`, diagnostics);
        if (portraitPath !== void 0 || portraitAvailable !== void 0 || painting !== void 0) {
          resources.push(makeResource("image", "dock-portrait", availabilityFromLegacyFlag(portraitAvailable, portraitPath), portraitPath, painting ? { painting } : {}, provenance, ["dock-thumbnail"]));
        }
        if (rawSkin.voices !== void 0 && !Array.isArray(rawSkin.voices)) diagnostics.push({ path: `${skinPath}.voices`, code: "array", message: "expected an array when present" });
        if (Array.isArray(rawSkin.voices)) {
          rawSkin.voices.forEach((rawVoice, voiceIndex) => {
            const voicePath = `${skinPath}.voices[${voiceIndex}]`;
            if (!isObject(rawVoice)) {
              diagnostics.push({ path: voicePath, code: "object", message: "expected a voice object" });
              return;
            }
            const key = requiredString(rawVoice.key, `${voicePath}.key`, diagnostics);
            const cue = optionalString(rawVoice.cue, `${voicePath}.cue`, diagnostics);
            const audioPath = optionalString(rawVoice.audioPath, `${voicePath}.audioPath`, diagnostics);
            const available = optionalBoolean(rawVoice.available, `${voicePath}.available`, diagnostics);
            if (key) resources.push(makeResource("audio", "voice-line", availabilityFromLegacyFlag(available, audioPath), audioPath, { voiceKey: key, ...cue ? { cue } : {} }, provenance, ["audio-playback"], "ja-JP"));
          });
        }
        const sourceIdentities = sourceSkinIds.map((sourceId) => immutable({
          shipId: id,
          skinId: skinId(sourceId),
          sourceSystem: "static-skin-catalog"
        }));
        skins.push(freezeSkin(id, skinId(rawSkinId), skinName, resources, provenance, sourceIdentities));
      });
      ships.push(immutable({ id, ...name !== void 0 ? { name } : {}, skins, provenance: optionalProvenance("static-skin-catalog", rawShipId) }));
    });
    return finish(diagnostics, ships);
  }
  function adaptDockCatalog(input) {
    const diagnostics = [];
    if (!Array.isArray(input)) throw new CatalogValidationError([{ path: "$", code: "array", message: "expected a Dock catalog array" }]);
    const seen = /* @__PURE__ */ new Set();
    const skins = [];
    input.forEach((row, index) => {
      const path = `[${index}]`;
      if (!isObject(row)) {
        diagnostics.push({ path, code: "object", message: "expected a Dock row object" });
        return;
      }
      const ship = requiredString(row.shipId, `${path}.shipId`, diagnostics);
      const skin = requiredString(row.skinId, `${path}.skinId`, diagnostics);
      const displayName = requiredString(row.displayName, `${path}.displayName`, diagnostics);
      const folder = requiredString(row.folder, `${path}.folder`, diagnostics);
      const prefab = optionalString(row.prefab, `${path}.prefab`, diagnostics);
      const mode = optionalString(row.mode, `${path}.mode`, diagnostics);
      if (!ship || !skin || !displayName || !folder) return;
      const key = `${ship}\0${skin}`;
      if (seen.has(key)) diagnostics.push({ path, code: "duplicate-skin", message: `duplicate skin identity (${ship}, ${skin})` });
      seen.add(key);
      const provenance = optionalProvenance("dock-catalog", `${ship}/${skin}`);
      const packageResource = makeResource(mode === "spine" ? "spine" : "package", "installed-skin", "unknown", folder, {
        folder,
        ...prefab ? { prefab } : {},
        ...mode ? { mode } : {}
      }, provenance, ["local-package"]);
      skins.push(freezeSkin(shipId(ship), skinId(skin), displayName, [packageResource], provenance));
    });
    return finish(diagnostics, skins);
  }
  function adaptSpineCatalog(input) {
    const diagnostics = [];
    if (!isObject(input) || !Array.isArray(input.models)) throw new CatalogValidationError([{ path: "$", code: "models-array", message: "expected an object with a models array" }]);
    if (input.schemaVersion !== void 0 && (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1)) {
      diagnostics.push({ path: "schemaVersion", code: "positive-integer", message: "expected a positive integer when present" });
    }
    const mappings = [];
    input.models.forEach((rawModel, modelIndex) => {
      const modelPath = `models[${modelIndex}]`;
      if (!isObject(rawModel)) {
        diagnostics.push({ path: modelPath, code: "object", message: "expected a Spine model object" });
        return;
      }
      const prefab = requiredString(rawModel.prefab, `${modelPath}.prefab`, diagnostics);
      const folder = requiredString(rawModel.folder, `${modelPath}.folder`, diagnostics);
      if (!Array.isArray(rawModel.layers) || rawModel.layers.length === 0) {
        diagnostics.push({ path: `${modelPath}.layers`, code: "layers-array", message: "expected a non-empty layers array" });
      } else {
        rawModel.layers.forEach((layer, layerIndex) => {
          const layerPath = `${modelPath}.layers[${layerIndex}]`;
          if (!isObject(layer)) {
            diagnostics.push({ path: layerPath, code: "object", message: "expected a Spine layer object" });
            return;
          }
          requiredString(layer.skeleton, `${layerPath}.skeleton`, diagnostics);
          if (!Array.isArray(layer.atlases) || layer.atlases.length === 0) {
            diagnostics.push({ path: `${layerPath}.atlases`, code: "atlases-array", message: "expected a non-empty atlas path array" });
          } else {
            layer.atlases.forEach((atlas, atlasIndex) => requiredString(atlas, `${layerPath}.atlases[${atlasIndex}]`, diagnostics));
          }
        });
      }
      if (!Array.isArray(rawModel.jpSkins)) diagnostics.push({ path: `${modelPath}.jpSkins`, code: "array", message: "expected an array" });
      if (!prefab || !folder || !Array.isArray(rawModel.jpSkins) || !Array.isArray(rawModel.layers)) return;
      rawModel.jpSkins.forEach((rawMapping, mappingIndex) => {
        const path = `${modelPath}.jpSkins[${mappingIndex}]`;
        if (!isObject(rawMapping)) {
          diagnostics.push({ path, code: "object", message: "expected a JP skin mapping object" });
          return;
        }
        const ship = requiredString(rawMapping.shipId, `${path}.shipId`, diagnostics);
        const skin = requiredString(rawMapping.skinId, `${path}.skinId`, diagnostics);
        const sourcePrefab = optionalString(rawMapping.prefab, `${path}.prefab`, diagnostics);
        const name = optionalString(rawMapping.nameJP, `${path}.nameJP`, diagnostics);
        const painting = optionalString(rawMapping.painting, `${path}.painting`, diagnostics);
        if (!ship || !skin) return;
        const provenance = optionalProvenance("spine-catalog", `${ship}/${skin}`);
        const resources = [makeResource("spine", "animated-painting", "unknown", folder, { prefab, folder, ...sourcePrefab ? { sourcePrefab } : {}, ...painting ? { painting } : {} }, provenance, ["animated", "spine-rendering"])];
        mappings.push(immutable({
          ...freezeSkin(shipId(ship), skinId(skin), name, resources, provenance),
          prefab,
          ...sourcePrefab ? { sourcePrefab } : {}
        }));
      });
    });
    return finish(diagnostics, mappings);
  }

  // src/domain/repository.ts
  var sourceOrder = ["static-skin-catalog", "dock-catalog", "spine-catalog"];
  function sourceRank(skin) {
    const source = skin.provenance[0]?.sourceSystem;
    const rank = sourceOrder.indexOf(source || "");
    return rank < 0 ? sourceOrder.length : rank;
  }
  function compareText(left, right) {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  function compareSkin(left, right) {
    return compareText(left.shipId, right.shipId) || compareText(left.skinId, right.skinId);
  }
  function canonicalValue(value) {
    if (Array.isArray(value)) return value.map(canonicalValue);
    if (value && typeof value === "object") {
      const record = value;
      return Object.fromEntries(Object.keys(record).sort(compareText).map((key) => [key, canonicalValue(record[key])]));
    }
    return value;
  }
  function canonicalJson(value) {
    return JSON.stringify(canonicalValue(value));
  }
  function cloneJsonTree(value) {
    if (Array.isArray(value)) return value.map((item) => cloneJsonTree(item));
    if (value && typeof value === "object") {
      const record = value;
      return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, cloneJsonTree(item)]));
    }
    return value;
  }
  function cloneProvenance(records) {
    return records.map((record) => cloneJsonTree(record)).sort((left, right) => compareText(canonicalJson(left), canonicalJson(right)));
  }
  function cloneResource(resource) {
    return {
      type: resource.type,
      role: resource.role,
      availability: resource.availability,
      ...resource.location !== void 0 ? { location: resource.location } : {},
      ...resource.locale !== void 0 ? { locale: resource.locale } : {},
      capabilities: [...resource.capabilities].sort(compareText),
      sourceIds: Object.fromEntries(Object.entries(resource.sourceIds).sort(([left], [right]) => compareText(left, right))),
      provenance: cloneProvenance(resource.provenance)
    };
  }
  function cloneSkin(skin) {
    return {
      shipId: skin.shipId,
      skinId: skin.skinId,
      ...skin.name !== void 0 ? { name: skin.name } : {},
      sourceIdentities: skin.sourceIdentities.map((identity) => cloneJsonTree(identity)),
      resources: skin.resources.map(cloneResource),
      provenance: cloneProvenance(skin.provenance)
    };
  }
  function cloneShip(ship) {
    return {
      id: ship.id,
      ...ship.name !== void 0 ? { name: ship.name } : {},
      skins: ship.skins.map(cloneSkin),
      provenance: cloneProvenance(ship.provenance)
    };
  }
  function resourceSortKey(resource) {
    return canonicalJson(resource);
  }
  function dedupeSourceIdentities(records) {
    const unique = /* @__PURE__ */ new Map();
    for (const record of records) {
      const key = JSON.stringify([record.shipId, record.skinId, record.sourceSystem, record.role || ""]);
      if (!unique.has(key)) unique.set(key, record);
    }
    return Array.from(unique.values()).sort((left, right) => compareText(left.shipId, right.shipId) || compareText(left.skinId, right.skinId) || compareText(left.sourceSystem, right.sourceSystem) || compareText(left.role || "", right.role || ""));
  }
  function freezeRef(ref) {
    return immutable({ shipId: ref.shipId, skinId: ref.skinId });
  }
  function aliasKey(ref) {
    if (!ref || typeof ref.shipId !== "string" || !ref.shipId || typeof ref.skinId !== "string" || !ref.skinId) return void 0;
    return skinRefKey(ref);
  }
  function createShipSkinRepository(input) {
    const diagnostics = [];
    const candidates = [];
    const sourceShips = (input.staticShips || []).map(cloneShip);
    for (const ship of sourceShips) {
      for (const skin of ship.skins) candidates.push(skin);
    }
    candidates.push(...(input.dockSkins || []).map(cloneSkin), ...(input.spineMappings || []).map(cloneSkin));
    candidates.sort((left, right) => compareSkin(left, right) || sourceRank(left) - sourceRank(right) || compareText(canonicalJson(left), canonicalJson(right)));
    const grouped = /* @__PURE__ */ new Map();
    for (const skin of candidates) {
      const key = skinRefKey(skin);
      const rows = grouped.get(key) || [];
      rows.push(skin);
      grouped.set(key, rows);
    }
    const mergedSkins = [];
    for (const rows of grouped.values()) {
      const orderedRows = [...rows].sort((left, right) => sourceRank(left) - sourceRank(right) || compareText(left.name || "", right.name || "") || compareText(canonicalJson(left), canonicalJson(right)));
      const identity = orderedRows[0];
      const namedRows = orderedRows.filter((row) => row.name !== void 0 && row.name.trim().length > 0);
      const preferredName = namedRows[0]?.name;
      const distinctNames = Array.from(new Set(namedRows.map((row) => row.name)));
      if (distinctNames.length > 1) {
        diagnostics.push({
          path: `skin(${identity.shipId},${identity.skinId}).name`,
          code: "metadata-conflict",
          message: `conflicting names ${distinctNames.map((name) => JSON.stringify(name)).join(", ")}; selected ${JSON.stringify(preferredName)} by source precedence`
        });
      }
      const resources = orderedRows.flatMap((row) => row.resources);
      const claims = /* @__PURE__ */ new Map();
      for (const resource of resources) {
        for (const [namespace, value] of Object.entries(resource.sourceIds)) {
          const claimKey = `${resource.type}\0${resource.role}\0${namespace}`;
          const values = claims.get(claimKey) || /* @__PURE__ */ new Set();
          values.add(value);
          claims.set(claimKey, values);
        }
      }
      for (const [claim, values] of claims) {
        if (values.size > 1) {
          const [type, role, namespace] = claim.split("\0");
          diagnostics.push({
            path: `skin(${identity.shipId},${identity.skinId}).resources.${role}.${namespace}`,
            code: "resource-claim-conflict",
            message: `conflicting ${type} resource identifiers retained: ${Array.from(values).sort(compareText).join(", ")}`
          });
        }
      }
      const stableResources = resources.map((resource, index) => ({ resource, index, key: resourceSortKey(resource) })).sort((left, right) => compareText(left.key, right.key) || left.index - right.index).map((item) => item.resource);
      const resourceCounts = /* @__PURE__ */ new Map();
      for (const resource of stableResources) {
        const key = resourceSortKey(resource);
        resourceCounts.set(key, (resourceCounts.get(key) || 0) + 1);
      }
      for (const [key, count] of resourceCounts) {
        if (count > 1) {
          diagnostics.push({
            path: `skin(${identity.shipId},${identity.skinId}).resources`,
            code: "duplicate-resource-mapping",
            message: `retained ${count} identical resource mappings with signature ${key}`
          });
        }
      }
      const sourceIdentities = dedupeSourceIdentities(orderedRows.flatMap((row) => row.sourceIdentities));
      const provenance = immutable(orderedRows.flatMap((row) => row.provenance));
      mergedSkins.push(immutable({
        shipId: identity.shipId,
        skinId: identity.skinId,
        ...preferredName !== void 0 ? { name: preferredName } : {},
        sourceIdentities,
        resources: stableResources,
        provenance
      }));
    }
    mergedSkins.sort(compareSkin);
    const shipsById = /* @__PURE__ */ new Map();
    const skinsByKey = /* @__PURE__ */ new Map();
    const skinsByShip = /* @__PURE__ */ new Map();
    for (const skin of mergedSkins) {
      skinsByKey.set(skinRefKey(skin), skin);
      const rows = skinsByShip.get(skin.shipId) || [];
      rows.push(skin);
      skinsByShip.set(skin.shipId, rows);
    }
    for (const sourceShip of [...sourceShips].sort((left, right) => compareText(left.id, right.id) || compareText(canonicalJson(left), canonicalJson(right)))) {
      const existing = shipsById.get(sourceShip.id);
      if (existing && existing.name !== sourceShip.name && sourceShip.name !== void 0) {
        diagnostics.push({ path: `ship(${sourceShip.id}).name`, code: "metadata-conflict", message: "conflicting ship names; selected static catalog value" });
      }
      const skins = skinsByShip.get(sourceShip.id) || [];
      const mergedShip = immutable({
        id: sourceShip.id,
        ...sourceShip.name !== void 0 ? { name: sourceShip.name } : existing?.name ? { name: existing.name } : {},
        skins,
        provenance: immutable([...existing?.provenance || [], ...sourceShip.provenance])
      });
      shipsById.set(sourceShip.id, mergedShip);
    }
    for (const skin of mergedSkins) {
      if (shipsById.has(skin.shipId)) continue;
      shipsById.set(skin.shipId, immutable({ id: skin.shipId, skins: skinsByShip.get(skin.shipId) || [], provenance: [] }));
    }
    const aliases = /* @__PURE__ */ new Map();
    const aliasEntries = [...input.aliases || []].map((alias) => ({
      alias,
      id: alias && typeof alias.id === "string" ? alias.id : ""
    })).sort((left, right) => compareText(left.id, right.id));
    const aliasIdCounts = /* @__PURE__ */ new Map();
    for (const entry of aliasEntries) {
      if (entry.id) aliasIdCounts.set(entry.id, (aliasIdCounts.get(entry.id) || 0) + 1);
    }
    const aliasCandidates = /* @__PURE__ */ new Map();
    for (let index = 0; index < aliasEntries.length; index++) {
      const { alias, id } = aliasEntries[index];
      const path = `aliases[${index}]`;
      if (!alias || typeof alias !== "object") {
        diagnostics.push({ path, code: "invalid-alias", message: "expected an alias object" });
        continue;
      }
      if (!id || !alias.canonical || !Array.isArray(alias.sourceRefs) || alias.sourceRefs.length === 0) {
        diagnostics.push({ path, code: "invalid-alias", message: "alias requires a non-empty id, canonical identity, and at least one source identity" });
        continue;
      }
      if ((aliasIdCounts.get(id) || 0) > 1) {
        diagnostics.push({ path, code: "duplicate-alias-id", message: `presentation ID ${id} is declared more than once` });
        continue;
      }
      const canonicalKey = aliasKey(alias.canonical);
      const sourceKeys = alias.sourceRefs.map(aliasKey);
      if (!canonicalKey || sourceKeys.some((key) => !key)) {
        diagnostics.push({ path, code: "invalid-alias", message: "alias contains an invalid shipId or skinId" });
        continue;
      }
      const allKeys = Array.from(/* @__PURE__ */ new Set([canonicalKey, ...sourceKeys])).sort(compareText);
      const missing = allKeys.filter((key) => !skinsByKey.has(key));
      if (missing.length) {
        diagnostics.push({ path, code: "unresolved-alias", message: `alias references unknown skin identities: ${missing.join(", ")}` });
        continue;
      }
      const canonical = freezeRef(alias.canonical);
      const sourceRefs = immutable(allKeys.map((key) => freezeRef(skinsByKey.get(key))));
      const resolution = immutable({ presentationId: id, canonical, sourceRefs });
      for (const key of allKeys) {
        const entries = aliasCandidates.get(key) || [];
        entries.push({ resolution, path });
        aliasCandidates.set(key, entries);
      }
    }
    const collidedAliasIds = /* @__PURE__ */ new Set();
    for (const [key, entries] of aliasCandidates) {
      const ids = Array.from(new Set(entries.map((entry) => entry.resolution.presentationId)));
      if (ids.length > 1) {
        diagnostics.push({ path: entries.map((entry) => entry.path).sort(compareText).join(","), code: "alias-collision", message: `skin identity ${key} belongs to conflicting presentation IDs: ${ids.sort(compareText).join(", ")}` });
        for (const id of ids) collidedAliasIds.add(id);
      }
    }
    for (const [key, entries] of aliasCandidates) {
      const ids = Array.from(new Set(entries.map((entry) => entry.resolution.presentationId)));
      if (ids.length > 1 || ids.some((id) => collidedAliasIds.has(id))) continue;
      if (ids.length === 1) {
        aliases.set(key, entries[0].resolution);
      }
    }
    const orderedShips = immutable(Array.from(shipsById.values()).sort((left, right) => compareText(left.id, right.id)));
    const orderedDiagnostics = immutable(diagnostics.sort((left, right) => compareText(left.path, right.path) || compareText(left.code, right.code) || compareText(left.message, right.message)));
    return Object.freeze({
      ships: orderedShips,
      diagnostics: orderedDiagnostics,
      getShip(id) {
        return shipsById.get(id);
      },
      getSkin(ref) {
        return skinsByKey.get(skinRefKey(ref));
      },
      listSkins(id) {
        return skinsByShip.get(id) || immutable([]);
      },
      getResources(ref, filter = {}) {
        const resources = skinsByKey.get(skinRefKey(ref))?.resources || [];
        return immutable(resources.filter((resource) => {
          if (filter.type !== void 0 && resource.type !== filter.type) return false;
          if (filter.role !== void 0 && resource.role !== filter.role) return false;
          if (filter.availability !== void 0 && resource.availability !== filter.availability) return false;
          if (filter.capability !== void 0 && !resource.capabilities.includes(filter.capability)) return false;
          if (filter.sourceId && resource.sourceIds[filter.sourceId.namespace] !== filter.sourceId.value) return false;
          return true;
        }));
      },
      resolvePresentation(ref) {
        return aliases.get(skinRefKey(ref));
      }
    });
  }

  // src/domain/resource-audit.ts
  var RESOURCE_REQUIREMENTS = Object.freeze({
    dockPortrait: "required",
    staticPainting: "required",
    effectiveJpVoice: "required",
    cubism: "optional",
    spine: "optional",
    extraAnimations: "optional",
    expressions: "optional"
  });

  // src/viewer/domain-repository.ts
  function usableStaticCatalog(input) {
    if (!input || typeof input !== "object" || !Array.isArray(input.ships)) return input;
    const source = input;
    const ships = source.ships.filter((ship) => ship && typeof ship.shipId === "string" && Array.isArray(ship.skins)).map((ship) => ({
      ...ship,
      skins: ship.skins.filter((skin) => Boolean(skin) && typeof skin === "object" && typeof skin.skinId === "string")
    }));
    return { ...source, ships };
  }
  function usableDockCatalog(input) {
    if (!Array.isArray(input)) return input;
    return input.filter((row) => row && typeof row.shipId === "string" && row.shipId && typeof row.skinId === "string" && row.skinId && typeof row.displayName === "string" && typeof row.folder === "string" && row.folder);
  }
  function usableSpineCatalog(input) {
    if (!input || typeof input !== "object" || !Array.isArray(input.models)) return input;
    const source = input;
    const models = source.models.filter((model) => model && typeof model.prefab === "string" && typeof model.folder === "string" && Array.isArray(model.layers) && Array.isArray(model.jpSkins)).map((model) => ({
      ...model,
      layers: model.layers.filter((layer) => Boolean(layer) && typeof layer === "object" && typeof layer.skeleton === "string" && Array.isArray(layer.atlases) && layer.atlases.every((atlas) => typeof atlas === "string")),
      jpSkins: model.jpSkins.filter((skin) => Boolean(skin) && typeof skin === "object" && typeof skin.shipId === "string" && typeof skin.skinId === "string")
    }));
    return { ...source, models };
  }
  function createRuntimeRepository(staticCatalog, dockCatalog, spineCatalog) {
    const inputDiagnostics = [];
    let staticShips = [];
    let dockSkins = [];
    let spineMappings = [];
    try {
      staticShips = adaptStaticSkinCatalog(usableStaticCatalog(staticCatalog));
    } catch (error) {
      inputDiagnostics.push(`Static catalog: ${String(error)}`);
    }
    try {
      dockSkins = adaptDockCatalog(usableDockCatalog(dockCatalog));
    } catch (error) {
      inputDiagnostics.push(`Dock catalog: ${String(error)}`);
    }
    try {
      spineMappings = adaptSpineCatalog(usableSpineCatalog(spineCatalog));
    } catch (error) {
      inputDiagnostics.push(`Spine catalog: ${String(error)}`);
    }
    const identities = /* @__PURE__ */ new Set();
    for (const ship of staticShips) {
      for (const skin of ship.skins) identities.add(JSON.stringify([skin.shipId, skin.skinId]));
    }
    for (const skin of [...dockSkins, ...spineMappings]) {
      identities.add(JSON.stringify([skin.shipId, skin.skinId]));
    }
    const aliases = [];
    for (const [rawShipId, pair] of Object.entries(CONFIRMED_DUALFORM_PAIRS)) {
      const canonical = { shipId: shipId(rawShipId), skinId: skinId(pair.cubismSkinId) };
      const source = { shipId: shipId(rawShipId), skinId: skinId(pair.spineSkinId) };
      if (!identities.has(JSON.stringify([canonical.shipId, canonical.skinId])) || !identities.has(JSON.stringify([source.shipId, source.skinId]))) continue;
      aliases.push({
        id: `dualform:${rawShipId}:${pair.cubismSkinId}:${pair.spineSkinId}`,
        canonical,
        sourceRefs: [canonical, source]
      });
    }
    return {
      repository: createShipSkinRepository({ staticShips, dockSkins, spineMappings, aliases }),
      inputDiagnostics
    };
  }
  function projectSkinResources(skin, legacySkin) {
    const resources = skin.resources;
    const painting = resources.find((resource) => resource.role === "painting");
    const portrait = resources.find((resource) => resource.role === "dock-portrait");
    const cubism = resources.find((resource) => resource.type === "cubism" || resource.role === "model");
    const installed = resources.find((resource) => resource.role === "installed-skin");
    const spine = resources.find((resource) => resource.type === "spine");
    const voiceResources = resources.filter((resource) => resource.role === "voice-line");
    const packageResource = installed || spine;
    const legacyVoices = new Map((legacySkin?.voices || []).map((voice) => [voice.key, voice]));
    return {
      name: skin.name,
      painting: painting?.sourceIds.painting || spine?.sourceIds.painting || null,
      imagePath: painting?.location || null,
      imageAvailable: painting?.availability === "available",
      dockPortraitPath: portrait?.location || null,
      dockPortraitAvailable: portrait?.availability === "available",
      animationPrefab: cubism?.sourceIds.animationPrefab || null,
      folder: packageResource?.location || null,
      prefab: packageResource?.sourceIds.prefab || null,
      mode: packageResource?.sourceIds.mode || (spine ? "spine" : null),
      voices: voiceResources.map((resource) => ({
        ...legacyVoices.get(String(resource.sourceIds.voiceKey)) || {},
        key: resource.sourceIds.voiceKey,
        cue: resource.sourceIds.cue,
        audioPath: resource.location,
        available: resource.availability === "available"
      }))
    };
  }
  function repositoryDockGroups(repository, displayRows) {
    const displayByKey = new Map(displayRows.map((row) => [`${row.shipId}\0${row.skinId}`, row]));
    const groups2 = /* @__PURE__ */ new Map();
    const orderedRefs = displayRows.map((row) => ({ shipId: row.shipId, skinId: row.skinId }));
    for (const ship of repository.ships) {
      for (const skin of ship.skins) {
        if (!displayByKey.has(`${ship.id}\0${skin.skinId}`)) {
          orderedRefs.push({ shipId: String(ship.id), skinId: String(skin.skinId) });
        }
      }
    }
    const seen = /* @__PURE__ */ new Set();
    for (const ref of orderedRefs) {
      const key = `${ref.shipId}\0${ref.skinId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const skin = repository.getSkin({ shipId: ref.shipId, skinId: ref.skinId });
      if (!skin) continue;
      const packageResource = skin.resources.find((resource) => resource.role === "installed-skin");
      const display = displayByKey.get(key);
      if (!packageResource?.location && !display?.folder) continue;
      const projection = projectSkinResources(skin, display);
      const row = {
        ...display,
        shipId: String(skin.shipId),
        skinId: String(skin.skinId),
        displayName: display?.displayName || skin.name || `${repository.getShip(String(skin.shipId))?.name || skin.shipId} - ${skin.skinId}`,
        folder: projection.folder || packageResource?.location || display?.folder || "",
        prefab: projection.prefab || display?.prefab,
        mode: projection.mode || display?.mode
      };
      const group = groups2.get(row.shipId) || [];
      group.push(row);
      groups2.set(row.shipId, group);
    }
    return groups2;
  }

  // src/viewer/catalog.ts
  var HIDDEN_DOCK_ALTERNATIVES = /* @__PURE__ */ new Set(["900001", "900330"]);
  var DOCK_FRAMES = /* @__PURE__ */ new Map([
    ["1", "normal"],
    ["2", "rare"],
    ["3", "elite"],
    ["4", "super-rare"],
    ["5", "ultra-rare"],
    ["4_0", "priority"],
    ["5_0", "decisive"],
    ["3_1", "meta-elite"],
    ["4_1", "meta-super-rare"]
  ]);
  function configureDockFrame(visual, frame) {
    const sprite = frame?.match(/(?:^|\/)[a-f0-9]+_(\d+(?:_\d+)?)\.png$/i)?.[1];
    const variant = DOCK_FRAMES.get(sprite);
    if (variant) visual.dataset.frame = variant;
  }
  function appendDockFrame(visual, path, appendImage) {
    if (!visual.dataset.frame) return appendImage(path, "dock-layer-frame");
    const layer = document.createElement("div");
    layer.className = "dock-layer-frame";
    layer.setAttribute("aria-hidden", "true");
    layer.style.borderImageSource = `url("${new URL("./" + path, document.baseURI).href}")`;
    visual.appendChild(layer);
  }
  function installCatalogMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      async buildDockCatalog() {
        const buildRevision = (this.dockBuildRevision || 0) + 1;
        this.dockBuildRevision = buildRevision;
        this.dockPortraitDiagnostics = [];
        const grid = document.getElementById("dockGrid");
        const summary = document.getElementById("dockSummary");
        if (!grid) return;
        const densityControls = document.getElementById("dockDensityControls");
        const densityPreference = preferences.getItem("dockDensity");
        this.setDockDensity(densityPreference || "compact", false);
        if (densityControls) {
          for (const button of densityControls.querySelectorAll("[data-dock-density]")) {
            button.onclick = () => {
              this.dockState?.saveScroll();
              this.setDockDensity(button.dataset.dockDensity);
              this.dockState?.restoreScroll();
            };
          }
        }
        try {
          const response = await fetch("./assets/dock-catalog.json", { cache: "no-store" });
          this.dockCatalog = response.ok ? await response.json() : [];
        } catch (_) {
          this.dockCatalog = [];
        }
        try {
          const response = await fetch("./assets/spine-catalog.json", { cache: "no-store" });
          const data = response.ok ? await response.json() : null;
          this.spineCatalogSource = data;
          this.spineCatalog = new Map((data?.models || []).map((model) => [String(model.prefab), model]));
        } catch (_) {
          this.spineCatalogSource = null;
          this.spineCatalog = /* @__PURE__ */ new Map();
        }
        try {
          const namesResponse = await fetch("./assets/dock-names-ja.json", { cache: "no-store" });
          const names = namesResponse.ok ? await namesResponse.json() : {};
          this.dockNames = names && typeof names === "object" && !Array.isArray(names) ? names : {};
        } catch (_) {
          this.dockNames = {};
        }
        try {
          const decorationResponse = await fetch("./assets/dock-decorations.json", { cache: "no-store" });
          const decorations = decorationResponse.ok ? await decorationResponse.json() : null;
          this.dockDecorations = decorations && typeof decorations === "object" && !Array.isArray(decorations) ? decorations : null;
        } catch (_) {
          this.dockDecorations = null;
        }
        try {
          const metaResponse = await fetch("./assets/dock-ship-meta.json", { cache: "no-store" });
          const metadata = metaResponse.ok ? await metaResponse.json() : {};
          this.dockShipMeta = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {};
        } catch (_) {
          this.dockShipMeta = {};
        }
        let fullCatalog = [];
        let fullNames = {};
        let fullDecorations = {};
        try {
          const fullResponse = await fetch("./assets/dock-catalog-full.json", { cache: "no-store" });
          fullCatalog = fullResponse.ok ? await fullResponse.json() : [];
          if (!Array.isArray(fullCatalog)) fullCatalog = [];
        } catch (_) {
          fullCatalog = [];
        }
        try {
          const fullNamesResponse = await fetch("./assets/dock-full-names-ja.json", { cache: "no-store" });
          const value = fullNamesResponse.ok ? await fullNamesResponse.json() : {};
          fullNames = value && typeof value === "object" && !Array.isArray(value) ? value : {};
        } catch (_) {
          fullNames = {};
        }
        try {
          const fullDecorationsResponse = await fetch("./assets/dock-full-decorations.json", { cache: "no-store" });
          const value = fullDecorationsResponse.ok ? await fullDecorationsResponse.json() : {};
          fullDecorations = value && typeof value === "object" && !Array.isArray(value) ? value : {};
        } catch (_) {
          fullDecorations = {};
        }
        this.fullDockDecorations = fullDecorations;
        try {
          const skinResponse = await fetch("./assets/static-skin-catalog.json", { cache: "no-store" });
          const skinData = skinResponse.ok ? await skinResponse.json() : null;
          this.staticSkinCatalogSource = skinData;
          this.staticSkinCatalog = skinData && Array.isArray(skinData.ships) ? skinData.ships : [];
        } catch (_) {
          this.staticSkinCatalogSource = null;
          this.staticSkinCatalog = [];
        }
        const runtimeDomain = createRuntimeRepository(this.staticSkinCatalogSource, this.dockCatalog, this.spineCatalogSource);
        this.domainRepository = runtimeDomain.repository;
        this.domainInputDiagnostics = runtimeDomain.inputDiagnostics;
        this.shipAliases = new Map(this.dockCatalog.filter((row) => row.legacyShipId).map((row) => [String(row.shipId), row]));
        this.repositoryDockRows = repositoryDockGroups(this.domainRepository, this.dockCatalog);
        this.unifiedSkinCache = /* @__PURE__ */ new Map();
        this.fullDockCatalog = fullCatalog;
        this.fullDockNames = fullNames;
        if (!Array.isArray(this.dockCatalog)) this.dockCatalog = [];
        if (!this.domainRepository) {
          const runtimeDomain2 = createRuntimeRepository({ ships: this.staticSkinCatalog || [] }, this.dockCatalog, this.spineCatalogSource || { models: [] });
          this.domainRepository = runtimeDomain2.repository;
          this.domainInputDiagnostics = runtimeDomain2.inputDiagnostics;
        }
        const modelAudit = await readLocalModels(this.dockCatalog, this.spineCatalogSource?.models ?? []);
        if (buildRevision !== this.dockBuildRevision) return;
        this.dockState?.dispose();
        this.dockState = void 0;
        this.refreshDockPreferences = void 0;
        const grouped = this.repositoryDockRows;
        if (!grouped.size && !fullCatalog.length) {
          grid.replaceChildren();
          if (summary) summary.textContent = "No generated local Dock catalog. Prepare the local JP Dock assets first.";
          return;
        }
        grid.replaceChildren();
        const cardContainer = document.createDocumentFragment ? document.createDocumentFragment() : grid;
        let totalShips = 0;
        for (const [shipId2, skins] of grouped) {
          if (HIDDEN_DOCK_ALTERNATIVES.has(String(shipId2))) continue;
          totalShips++;
          const card = document.createElement("article");
          card.className = "dock-card";
          card.dataset.shipId = shipId2;
          card.setAttribute("role", "button");
          const fullDecoration = this.dockDecorationForShip(shipId2, skins);
          const specificDecoration = this.dockDecorations?.[shipId2] || {};
          const decorationMap = { [shipId2]: { ...fullDecoration, ...specificDecoration } };
          const decoration = window.DockCatalog.decorationForShip(shipId2, decorationMap);
          card.classList?.add(decoration ? "dock-card-decorated" : "dock-card-neutral");
          card.tabIndex = 0;
          const full = fullCatalog.find((item) => String(item.shipId) === String(shipId2));
          const portrait = this.dockPortraitResolution(shipId2, skins, full?.portraitPath);
          const visual = document.createElement("div");
          visual.className = "dock-card-visual";
          configureDockFrame(visual, decoration?.frame);
          const appendDecorationImage = (path, className) => {
            if (!path) return;
            const layer = document.createElement("img");
            layer.className = className;
            layer.alt = "";
            layer.loading = "lazy";
            layer.decoding = "async";
            layer.setAttribute("aria-hidden", "true");
            layer.src = "./" + path;
            layer.onerror = () => layer.remove();
            visual.appendChild(layer);
          };
          appendDecorationImage(decoration?.background, "dock-layer-background");
          const image = document.createElement("img");
          image.className = "dock-card-portrait";
          image.alt = portrait.displayName;
          image.dataset.shipId = shipId2;
          image.dataset.skinId = portrait.skinId || "";
          image.dataset.displayName = portrait.displayName;
          image.width = 200;
          image.height = 267;
          image.loading = "lazy";
          image.decoding = "async";
          this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
          visual.appendChild(image);
          appendDockFrame(visual, decoration?.frame, appendDecorationImage);
          appendDecorationImage(decoration?.rarity, "dock-layer-rarity");
          appendDecorationImage(decoration?.classIcon, "dock-layer-class");
          const name = document.createElement("div");
          name.className = "dock-card-name";
          name.textContent = this.dockNames[shipId2] || portrait.displayName.split(" - ")[0] || portrait.displayName;
          visual.appendChild(name);
          const open = (event) => {
            const clickedShipId = String(event?.currentTarget?.dataset?.shipId || shipId2);
            this.openDockShip(clickedShipId);
            this.hideDock();
          };
          card.addEventListener("click", open);
          card.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              open();
            }
          });
          card.append(visual);
          cardContainer.appendChild(card);
        }
        const installedIds = new Set(grouped.keys());
        for (const item of fullCatalog) {
          const shipId2 = String(item.shipId);
          if (installedIds.has(shipId2) || HIDDEN_DOCK_ALTERNATIVES.has(shipId2)) continue;
          totalShips++;
          const card = document.createElement("article");
          card.className = "dock-card dock-card-static";
          card.dataset.shipId = shipId2;
          card.setAttribute("role", "button");
          const decoration = fullDecorations[shipId2] || {};
          card.classList?.add(decoration.background || decoration.frame ? "dock-card-decorated" : "dock-card-neutral");
          card.tabIndex = 0;
          const visual = document.createElement("div");
          visual.className = "dock-card-visual";
          configureDockFrame(visual, decoration?.frame);
          const appendStaticLayer = (path, className) => {
            if (!path) return;
            const layer = document.createElement("img");
            layer.className = className;
            layer.alt = "";
            layer.loading = "lazy";
            layer.decoding = "async";
            layer.setAttribute("aria-hidden", "true");
            layer.src = "./" + path;
            layer.onerror = () => layer.remove();
            visual.appendChild(layer);
          };
          appendStaticLayer(decoration.background, "dock-layer-background");
          const portrait = this.dockPortraitResolution(shipId2, [], item.portraitPath);
          const image = document.createElement("img");
          image.className = "dock-card-portrait";
          image.alt = fullNames[shipId2] || item.displayName;
          image.dataset.shipId = shipId2;
          image.dataset.skinId = portrait.skinId || "";
          image.dataset.displayName = portrait.displayName;
          image.width = 200;
          image.height = 267;
          image.loading = "lazy";
          image.decoding = "async";
          this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
          visual.appendChild(image);
          appendDockFrame(visual, decoration.frame, appendStaticLayer);
          appendStaticLayer(decoration.classIcon, "dock-layer-class");
          const name = document.createElement("div");
          name.className = "dock-card-name";
          name.textContent = fullNames[shipId2] || item.displayName;
          visual.appendChild(name);
          card.addEventListener("click", (event) => {
            const clickedShipId = String(event?.currentTarget?.dataset?.shipId || shipId2);
            this.openDockShip(clickedShipId);
            this.hideDock();
          });
          card.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              this.openDockShip(String(event.currentTarget?.dataset?.shipId || shipId2));
              this.hideDock();
            }
          });
          card.append(visual);
          cardContainer.appendChild(card);
        }
        if (cardContainer !== grid) grid.appendChild(cardContainer);
        this.dockState = bindDockSearch(
          grid,
          this.domainRepository,
          { ...fullNames, ...this.dockNames },
          this.spineCatalogSource?.models ?? [],
          this.dockCatalog,
          modelAudit,
          () => {
            this.setDockDensity("compact", false);
            preferences.removeItem("dockDensity");
          },
          new Map(this.dockCatalog.filter((row) => row.legacyShipId && row.shipId).map((row) => [String(row.legacyShipId), String(row.shipId)]))
        );
        this.refreshDockPreferences = this.dockState?.refresh;
        if (summary) summary.textContent = totalShips + " JP ships \xB7 " + this.dockCatalog.length + " catalog entries";
        this.dockPortraitDiagnostics = this.collectDockPortraitDiagnostics(grouped, fullCatalog);
        this.updateQaControls();
      },
      collectDockPortraitDiagnostics(grouped, fullCatalog = []) {
        const missing = [];
        const projected = new Map(grouped);
        for (const [shipId2, skins] of this.unifiedSkinCache || []) {
          if (skins.length) projected.set(shipId2, skins);
        }
        for (const [shipId2, rows] of projected) {
          for (const row of rows) {
            const paths = this.compactPortraitPathsForSkin(row);
            if (!paths.length) missing.push({ shipId: String(shipId2), skinId: String(row.skinId), displayName: row.displayName });
          }
        }
        for (const row of fullCatalog || []) {
          const shipId2 = String(row.shipId);
          if (!projected.has(shipId2) && !this.compactPortraitCandidates(shipId2, [], row.portraitPath).length) {
            missing.push({ shipId: shipId2, skinId: null, displayName: row.displayName || this.fullDockNames?.[shipId2] || shipId2 });
          }
        }
        return missing;
      },
      compactPortraitCandidates(shipId2, installedSkins = [], fallbackPath = null) {
        const id = String(shipId2);
        const candidates = [];
        const add = (path) => {
          if (typeof path !== "string" || !path) return;
          if (!this.isCompactPortraitPath(path)) return;
          if (!candidates.includes(path)) candidates.push(path);
        };
        for (const skin of installedSkins || []) {
          if (skin.dockPortraitAvailable === true) add(skin.dockPortraitPath);
        }
        add(fallbackPath);
        for (const skin of installedSkins || []) {
          if (skin.folder) add(`assets/${skin.folder}/icon.png`);
        }
        return candidates.slice(0, 4);
      },
      dockDecorationForShip(shipId2, skins = []) {
        const id = String(shipId2);
        const direct = this.fullDockDecorations?.[id] || this.dockDecorations?.[id] || {};
        if (Object.keys(direct).length) return direct;
        const model = skins.map((skin) => skin.prefab && this.spineCatalog?.get(String(skin.prefab))).find((candidate) => candidate?.jpSkins?.some((row) => String(row.shipId) === id));
        const alias = model?.jpSkins?.filter(
          (row) => Array.isArray(row.matchedFields) && row.matchedFields.includes("painting")
        ).map((row) => String(row.shipId)).find((candidate) => this.fullDockDecorations?.[candidate]);
        return alias ? this.fullDockDecorations[alias] || {} : {};
      },
      dockPortraitResolution(shipId2, installedSkins, fallbackPath) {
        const id = String(shipId2);
        const skins = this.unifiedSkinsForShip(id);
        const preferred = this.preferredSkin(id, skins);
        const selected = preferred || skins.find((skin) => skin.isDefault) || skins[0];
        const paths = this.compactPortraitPathsForSkin(selected);
        if (!selected && this.isCompactPortraitPath(fallbackPath)) paths.push(fallbackPath);
        const displayName = selected?.displayName || this.fullDockNames?.[id] || id;
        if (!paths.length) {
          this.recordMissingDockPortrait(id, selected?.skinId || null, displayName);
        }
        return {
          skinId: selected?.skinId || null,
          displayName,
          paths
        };
      },
      recordMissingDockPortrait(shipId2, skinId2, displayName) {
        this.dockPortraitDiagnostics || (this.dockPortraitDiagnostics = []);
        const key = `${String(shipId2)}:${skinId2 || "unknown"}`;
        if (this.dockPortraitDiagnostics.some((item) => item.key === key)) return;
        this.dockPortraitDiagnostics.push({ key, shipId: String(shipId2), skinId: skinId2 || null, displayName });
      },
      compactPortraitPathsForSkin(skin) {
        if (!skin) return [];
        const paths = [];
        const add = (path) => {
          if (typeof path !== "string" || !path) return;
          if (!this.isCompactPortraitPath(path)) return;
          if (!paths.includes(path)) paths.push(path);
        };
        if (skin.dockPortraitAvailable === true) add(skin.dockPortraitPath);
        if (skin.folder) add(`assets/${skin.folder}/icon.png`);
        return paths.slice(0, 2);
      },
      isCompactPortraitPath(path) {
        return typeof path === "string" && (/^assets\/static-skins\/dock-icons\/[^/]+\.(?:png|webp|jpg|jpeg)$/i.test(path) || /^assets\/dock-full\/portraits\/[^/]+\.(?:png|webp|jpg|jpeg)$/i.test(path) || /^assets\/[^/]+\/icon\.(?:png|webp|jpg|jpeg)$/i.test(path));
      },
      getDockPortraitDiagnostics() {
        return [...this.dockPortraitDiagnostics || []];
      },
      preferredSkin(id, skins) {
        const resolve = (value) => value && skins.find((skin) => skin.skinId === value || skin.sourceSkinIds?.includes(value));
        const viewerKey = "viewerDefaultSkin_" + id;
        const portraitKey = "dockPortrait_" + id;
        const saved = preferences.getItem(viewerKey);
        const portrait = preferences.getItem(portraitKey);
        let preferred = resolve(saved) || resolve(portrait);
        const alias = this.shipAliases?.get(String(id));
        if (alias && resolve(alias.skinId)) {
          const old = alias.legacyShipId;
          const marker = "migratedShip_" + old;
          if (!preferences.getItem(marker)) {
            const animation = "spineAnimationEnabled_";
            const enabled = preferences.getItem(animation + old);
            const legacyPreferred = preferences.getItem("viewerDefaultSkin_" + old) === old || preferences.getItem("dockPortrait_" + old) === old;
            if (enabled != null && !preferences.hasEntry(animation + alias.skinId))
              preferences.setItem(animation + alias.skinId, enabled);
            if (!preferences.hasEntry(viewerKey) && !preferences.hasEntry(portraitKey) && legacyPreferred) {
              preferred = resolve(alias.skinId);
              preferences.setItem(viewerKey, preferred.skinId);
              preferences.setItem(portraitKey, preferred.skinId);
            }
            if (enabled != null || legacyPreferred) preferences.setItem(marker, "1");
          }
        }
        return preferred;
      },
      setDockPortraitSkin(shipId2, skinId2) {
        const id = String(shipId2);
        const skins = this.unifiedSkinsForShip(id);
        const skin = skins.find((row) => row.skinId === String(skinId2) || row.sourceSkinIds?.includes(String(skinId2)));
        if (skinId2 !== null && !skin) return false;
        if (skinId2 === null) this.preferredSkin(id, skins);
        for (const prefix of ["viewerDefaultSkin_", "dockPortrait_"]) {
          if (skin) preferences.setItem(prefix + id, skin.skinId);
          else preferences.removeItem(prefix + id);
        }
        const old = globalThis.document?.querySelector?.('#dockGrid .dock-card-portrait[data-ship-id="' + id + '"]');
        if (old?.parentElement) {
          const visual = old.parentElement;
          const portrait = this.dockPortraitResolution(id);
          const image = old.cloneNode(false);
          old.onerror = null;
          image.removeAttribute("src");
          image.dataset.skinId = portrait.skinId || "";
          image.dataset.displayName = portrait.displayName;
          delete visual.dataset.portraitUnavailable;
          old.replaceWith(image);
          this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
        }
        return true;
      },
      setDockPortraitImage(image, visual, paths, displayName) {
        const candidates = Array.isArray(paths) ? paths.filter((path) => typeof path === "string" && path) : [];
        let index = 0;
        image.alt = displayName;
        image.onerror = () => {
          index += 1;
          if (index < candidates.length) {
            image.src = "./" + candidates[index];
            return;
          }
          image.onerror = null;
          image.removeAttribute("src");
          image.alt = "Portrait unavailable";
          visual.dataset.portraitUnavailable = "true";
          this.recordResourceRuntimeError?.({ action: "dock-portrait", resourcePath: candidates[candidates.length - 1] || "", stage: "image-load", errorCode: "image-error" }, {
            shipId: String(image.dataset.shipId || ""),
            skinId: String(image.dataset.skinId || ""),
            mode: "dock"
          });
          this.recordMissingDockPortrait(image.dataset.shipId, image.dataset.skinId, image.dataset.displayName || displayName);
        };
        if (candidates.length) image.src = "./" + candidates[0];
        else {
          image.removeAttribute("src");
          image.alt = "Portrait unavailable";
          visual.dataset.portraitUnavailable = "true";
          this.recordResourceRuntimeError?.({ action: "dock-portrait", resourcePath: "", stage: "mapping", errorCode: "missing-path" }, {
            shipId: String(image.dataset.shipId || ""),
            skinId: String(image.dataset.skinId || ""),
            mode: "dock"
          });
        }
      },
      setDockDensity(density, persist = true) {
        const allowed = ["large", "medium", "compact"];
        const selected = allowed.includes(density) ? density : "compact";
        const dock = document.getElementById("dockView");
        if (dock) dock.dataset.density = selected;
        if (persist) preferences.setItem("dockDensity", selected);
        const controls = document.getElementById("dockDensityControls");
        if (controls) {
          for (const button of controls.querySelectorAll("[data-dock-density]")) {
            button.setAttribute("aria-pressed", String(button.dataset.dockDensity === selected));
          }
        }
        return selected;
      },
      initSkinRail() {
        if (this.skinRailInitialized) return;
        this.skinRailInitialized = true;
        const rail = document.getElementById("skinRail");
        const toggle = document.getElementById("skinRailToggle");
        const content = document.getElementById("skinRailContent");
        const narrow = window.matchMedia("(max-width: 1366px)");
        const setCollapsed = (collapsed) => {
          rail.classList.toggle("collapsed", collapsed);
          content.hidden = collapsed;
          toggle.setAttribute("aria-expanded", String(!collapsed));
          toggle.textContent = collapsed ? "\u2039 Skins" : "\u203A Skins";
          toggle.title = collapsed ? "Show JP skins" : "Hide JP skins";
          if (!collapsed) rail.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
        };
        const restore = () => {
          const saved = preferences.getItem("viewerSkinRailCollapsed");
          setCollapsed(saved === null ? narrow.matches : saved === "true");
        };
        restore();
        narrow.addEventListener("change", restore);
        toggle.addEventListener("click", () => {
          setCollapsed(!content.hidden);
          preferences.setItem("viewerSkinRailCollapsed", String(content.hidden));
        });
        rail.addEventListener("keydown", (event) => {
          if (event.key === "Escape" && !content.hidden) {
            toggle.click();
            toggle.focus();
          }
        });
      },
      staticQuotes(ship, skin) {
        const base = ship.skins.find((item) => item.isDefault === true);
        const lines = /* @__PURE__ */ new Map();
        for (const voice of base?.voices || []) {
          lines.set(voice.key, { ...voice, specific: false, sourceSkinId: base.skinId });
        }
        for (const voice of skin.voices || []) {
          const original = lines.get(voice.key);
          const comparable = Boolean(original?.cue && voice.cue);
          const specific = skin !== base && (voice.own === true || voice.own !== false && comparable && voice.cue !== original.cue);
          lines.set(voice.key, { ...voice, specific, sourceSkinId: skin.skinId });
        }
        return Array.from(lines.values());
      },
      populateShipSkinSelect(shipId2) {
        this.currentViewerShipId = String(shipId2);
        const skins = this.unifiedSkinsForShip(shipId2);
        const list = document.getElementById("viewerSkinList");
        const rail = document.getElementById("skinRail");
        if (rail) rail.hidden = !skins.length;
        if (!list) return;
        list.replaceChildren();
        const activeId = String(this.currentUnifiedSkinId || "");
        const preferred = this.preferredSkin(shipId2, skins);
        for (const skin of skins) {
          const row = document.createElement("div");
          row.className = "viewer-skin-row";
          const choice = document.createElement("button");
          choice.type = "button";
          choice.className = "viewer-skin-choice";
          choice.dataset.skinId = skin.skinId;
          choice.setAttribute("aria-current", String(skin.skinId === activeId));
          choice.textContent = skin.displayName;
          if (skin.mode === "live2d" || skin.mode === "dual" || skin.mode === "dualform") {
            const badge = document.createElement("span");
            badge.className = "viewer-skin-badge";
            badge.textContent = skin.mode === "dualform" ? " Static / Live2D / Spine" : skin.mode === "dual" ? skin.staticAvailable ? " Static / Dynamic" : " Live2D / Dynamic" : " Live2D";
            choice.appendChild(badge);
          }
          choice.addEventListener("click", () => {
            this.selectUnifiedSkin(shipId2, skin.skinId);
            list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
          });
          const setDefault = document.createElement("button");
          setDefault.type = "button";
          setDefault.className = "viewer-skin-default";
          const isDefault = preferred?.skinId === skin.skinId;
          setDefault.setAttribute("aria-pressed", String(isDefault));
          setDefault.textContent = isDefault ? "\u2605" : "\u2606";
          setDefault.title = (isDefault ? "Reset to original skin" : "Use for Viewer and Dock") + " \xB7 " + skin.displayName;
          setDefault.setAttribute("aria-label", setDefault.title);
          setDefault.addEventListener("click", () => {
            this.setDockPortraitSkin(shipId2, isDefault ? null : skin.skinId);
            this.populateShipSkinSelect(shipId2);
            list.querySelector?.('[aria-pressed="true"]')?.focus();
          });
          row.append(choice, setDefault);
          list.appendChild(row);
        }
        list.querySelector?.('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
      },
      unifiedSkinsForShip(shipId2) {
        const id = String(shipId2);
        if (this.unifiedSkinCache?.has(id)) return this.unifiedSkinCache.get(id);
        if (!this.domainRepository) {
          const runtimeDomain = createRuntimeRepository({ ships: this.staticSkinCatalog || [] }, this.dockCatalog || [], { models: [] });
          this.domainRepository = runtimeDomain.repository;
          this.domainInputDiagnostics = runtimeDomain.inputDiagnostics;
        }
        if (!this.repositoryDockRows) {
          const dock = this.dockCatalog || [];
          this.shipAliases = new Map(dock.filter((row) => row.legacyShipId).map((row) => [String(row.shipId), row]));
          this.repositoryDockRows = repositoryDockGroups(this.domainRepository, dock);
        }
        const domainSkins = this.domainRepository?.listSkins(id) || [];
        if (!domainSkins.length) return [];
        const domainById = new Map(domainSkins.map((skin) => [String(skin.skinId), skin]));
        const staticSource = (this.staticSkinCatalog || []).find((ship) => String(ship.shipId) === id);
        const prepared = staticSource ? {
          ...staticSource,
          skins: (staticSource.skins || []).filter((skin) => domainById.has(String(skin.skinId))).map((skin) => ({
            ...skin,
            ...projectSkinResources(domainById.get(String(skin.skinId)), skin)
          }))
        } : null;
        const installed = [...this.repositoryDockRows?.get(id) || []].map((row) => ({
          ...row,
          ...projectSkinResources(domainById.get(String(row.skinId)), row)
        }));
        const installedById = new Map(installed.map((skin) => [String(skin.skinId), skin]));
        const skins = [];
        const seen = /* @__PURE__ */ new Set();
        const dualPair = CONFIRMED_DUALFORM_PAIRS[id];
        const preparedById = new Map((prepared?.skins || []).map((skin) => [String(skin.skinId), skin]));
        const cubismSkin = dualPair && preparedById.get(dualPair.cubismSkinId);
        const spineSkin = dualPair && preparedById.get(dualPair.spineSkinId);
        const cubismLive = dualPair && installedById.get(dualPair.cubismSkinId);
        const spineLive = dualPair && installedById.get(dualPair.spineSkinId);
        const dualFormResolution = dualPair && this.domainRepository.resolvePresentation({ shipId: id, skinId: dualPair.cubismSkinId });
        const aliasContainsSpine = dualFormResolution?.sourceRefs.some((ref) => String(ref.shipId) === id && String(ref.skinId) === dualPair?.spineSkinId);
        if (dualPair && aliasContainsSpine && cubismSkin && spineSkin && cubismLive?.mode !== "spine" && cubismLive?.folder && spineLive?.mode === "spine" && spineLive?.folder) {
          const cubismVoices = this.staticQuotes(prepared, cubismSkin);
          const voiceKeys = new Set(cubismVoices.map((voice) => voice.key));
          const voices = cubismVoices.concat(this.staticQuotes(prepared, spineSkin).filter((voice) => !voiceKeys.has(voice.key)));
          seen.add(dualPair.cubismSkinId);
          seen.add(dualPair.spineSkinId);
          skins.push({
            shipId: id,
            skinId: dualPair.cubismSkinId,
            sourceSkinIds: [dualPair.cubismSkinId, dualPair.spineSkinId],
            cubismSkinId: dualPair.cubismSkinId,
            spineSkinId: dualPair.spineSkinId,
            displayName: typeof cubismSkin.name === "string" && !cubismSkin.name.includes("?") ? cubismSkin.name : this.fullDockNames?.[id] || id,
            mode: "dualform",
            dualForm: true,
            dualFormMode: this.dualFormModeForSkin(id, dualPair.cubismSkinId),
            modes: ["static", "live2d", "spine"],
            folder: cubismLive.folder,
            prefab: cubismLive.prefab || cubismSkin.animationPrefab || null,
            spineFolder: spineLive.folder,
            spinePrefab: spineLive.prefab || spineLive.folder.split("/").pop(),
            painting: cubismSkin.painting || null,
            imagePath: cubismSkin.imagePath || null,
            imageAvailable: cubismSkin.imageAvailable === true,
            dockPortraitPath: cubismSkin.dockPortraitPath || null,
            dockPortraitAvailable: cubismSkin.dockPortraitAvailable === true,
            staticAvailable: cubismSkin.imageAvailable === true && Boolean(cubismSkin.imagePath),
            dynamicAvailable: true,
            isDefault: cubismSkin.isDefault === true,
            voices
          });
        }
        for (const skin of prepared?.skins || []) {
          const key = String(skin.skinId);
          if (seen.has(key)) continue;
          const live = installedById.get(key);
          const staticAvailable = skin.imageAvailable === true && Boolean(skin.imagePath);
          const dynamicAvailable = Boolean(live && live.mode !== "spine" && live.folder);
          const spinePrefab = live?.prefab || (live?.mode === "spine" ? live.folder?.split("/").pop() : null);
          skins.push({
            shipId: id,
            skinId: key,
            sourceSkinIds: [key],
            displayName: typeof skin.name === "string" && !skin.name.includes("?") ? skin.name : this.fullDockNames?.[id] || skin.name || id,
            mode: live?.mode === "spine" || key === "131172" && id === "10117" ? "spine" : key === "9600032" && id === "960003" && live ? "dual" : dynamicAvailable && staticAvailable ? "dual" : dynamicAvailable ? "live2d" : "static",
            folder: live?.folder || null,
            prefab: spinePrefab || skin.animationPrefab || null,
            painting: skin.painting || null,
            imagePath: skin.imagePath || null,
            imageAvailable: skin.imageAvailable === true,
            dockPortraitPath: skin.dockPortraitPath || null,
            dockPortraitAvailable: skin.dockPortraitAvailable === true,
            staticAvailable,
            dynamicAvailable,
            isDefault: skin.isDefault === true,
            voices: dynamicAvailable && !staticAvailable ? [] : this.staticQuotes(prepared, skin)
          });
          seen.add(key);
        }
        for (const skin of installed) {
          const key = String(skin.skinId);
          if (seen.has(key)) continue;
          skins.push({
            shipId: id,
            skinId: key,
            sourceSkinIds: [key],
            displayName: typeof skin.displayName === "string" && !skin.displayName.includes("?") ? skin.displayName : this.fullDockNames?.[id] || skin.displayName || id,
            mode: skin.mode === "spine" ? "spine" : key === "9600032" && id === "960003" ? "dual" : "live2d",
            folder: skin.folder,
            prefab: skin.prefab,
            painting: skin.painting || null,
            imagePath: null,
            imageAvailable: false,
            isDefault: false,
            voices: []
          });
        }
        this.unifiedSkinCache?.set(id, skins);
        return skins;
      },
      dualFormModeForSkin(shipId2, skinId2) {
        const key = `dualFormMode_${String(shipId2)}_${String(skinId2)}`;
        const saved = preferences.getItem(key);
        if (DUALFORM_MODES.has(saved)) return saved;
        if (preferences.getItem("spineAnimationEnabled_" + String(CONFIRMED_DUALFORM_PAIRS[String(shipId2)]?.spineSkinId || "")) === "true") {
          return "spine";
        }
        return preferences.getItem("spineAnimationEnabled_" + String(skinId2)) === "false" ? "static" : "live2d";
      }
    });
  }

  // src/viewer/qa.ts
  function installQaMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      handleQaKeydown(event) {
        if (!this.qaModeEnabled || event.altKey || event.ctrlKey || event.metaKey) return false;
        if (!this.isQaShipOpen()) return false;
        const target = event.target;
        if (!document.getElementById("qaReportForm")?.hidden) return false;
        if (document.getElementById("charModal")?.classList.contains("open") || document.querySelector('dialog[open], [role="dialog"].open, .modal.open')) return false;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.tagName === "BUTTON" || target.tagName === "A" || target.isContentEditable || target.closest?.('button, a, [role="button"], [contenteditable="true"]') || document.getElementById("qaReportForm")?.contains(target))) return false;
        const key = String(event.key).toLowerCase();
        if (!["arrowleft", "a", "arrowright", "d", "arrowup", "w", "arrowdown", "s"].includes(key)) return false;
        const moved = key === "arrowleft" || key === "a" ? this.qaNavigate(-1) : key === "arrowright" || key === "d" ? this.qaNavigate(1) : this.qaNavigateSkin(key === "arrowup" || key === "w" ? -1 : 1);
        if (moved) event.preventDefault();
        return moved;
      },
      qaShipIds() {
        const ids = [];
        const seen = /* @__PURE__ */ new Set();
        const add = (row) => {
          if (!row || row.shipId === void 0 || row.shipId === null) return;
          const id = String(row.shipId);
          if (!id || seen.has(id)) return;
          seen.add(id);
          ids.push(id);
        };
        for (const row of this.dockCatalog || []) add(row);
        for (const row of this.fullDockCatalog || []) add(row);
        for (const row of this.staticSkinCatalog || []) add(row);
        return ids;
      },
      qaReports() {
        try {
          const records = JSON.parse(preferences.getItem("manualQaReports") || "[]");
          return Array.isArray(records) ? records.filter((item) => item && typeof item === "object") : [];
        } catch (_) {
          return [];
        }
      },
      setQaMode(enabled) {
        this.qaModeEnabled = Boolean(enabled);
        preferences.setItem("qaModeEnabled", String(this.qaModeEnabled));
        const ids = this.qaShipIds();
        if (this.qaModeEnabled && this.currentViewerShipId) {
          this.qaShipIndex = Math.max(0, ids.indexOf(String(this.currentViewerShipId)));
        }
        this.updateQaControls();
      },
      updateQaControls() {
        const enabled = Boolean(this.qaModeEnabled);
        const shipOpen = this.isQaShipOpen();
        const ids = this.qaShipIds();
        const index = ids.indexOf(String(this.currentViewerShipId || ""));
        const status2 = document.getElementById("qaModeStatus");
        const navigation = document.getElementById("qaModeNavigation");
        const reportButton = document.getElementById("qaReportButton");
        const exportButton = document.getElementById("qaExportReportsButton");
        const reports = this.qaReports();
        if (status2) {
          status2.hidden = !enabled || !shipOpen;
          status2.textContent = index >= 0 ? `Ship ${index + 1} / ${ids.length}` : `Ship \u2014 / ${ids.length}`;
        }
        if (navigation) navigation.hidden = !enabled || !shipOpen;
        const previous = document.getElementById("qaPreviousButton");
        const next = document.getElementById("qaNextButton");
        if (previous) previous.disabled = index <= 0;
        if (next) next.disabled = index < 0 || index >= ids.length - 1;
        if (reportButton) reportButton.hidden = !enabled || !shipOpen || index < 0;
        const reference = document.getElementById("qaCurrentReference");
        const skin = this.unifiedSkinsForShip(this.currentViewerShipId || "").find((item) => String(item.skinId) === String(this.currentUnifiedSkinId || ""));
        if (reference) reference.hidden = !enabled || !shipOpen || index < 0;
        const assign = (id, value) => {
          const node = document.getElementById(id);
          if (node) node.textContent = value || "\u2014";
        };
        assign("qaCurrentShipId", index >= 0 ? String(this.currentViewerShipId) : "\u2014");
        assign("qaCurrentSkinId", skin?.skinId || "\u2014");
        assign("qaCurrentSourceSkinIds", skin?.sourceSkinIds?.join(", ") || skin?.skinId || "\u2014");
        assign("qaCurrentPrefab", skin?.prefab || "\u2014");
        assign("qaCurrentMode", skin?.mode || (index >= 0 ? "unprepared" : "\u2014"));
        if (exportButton) exportButton.hidden = !enabled || reports.length === 0;
        this.renderQaReports();
      },
      qaNavigate(direction) {
        if (!this.isQaShipOpen()) return false;
        const ids = this.qaShipIds();
        if (!ids.length) return false;
        const current = ids.indexOf(String(this.currentViewerShipId || ""));
        const start = current >= 0 ? current : Math.min(this.qaShipIndex, ids.length - 1);
        const next = start + Math.sign(Number(direction));
        if (next < 0 || next >= ids.length) return false;
        this.qaOpenShip(ids[next]);
        return true;
      },
      qaNavigateSkin(direction) {
        if (!this.isQaShipOpen()) return false;
        const skins = this.unifiedSkinsForShip(String(this.currentViewerShipId));
        if (skins.length < 2) return false;
        const current = skins.findIndex((skin) => String(skin.skinId) === String(this.currentUnifiedSkinId));
        const start = current >= 0 ? current : 0;
        const next = (start + Math.sign(Number(direction)) + skins.length) % skins.length;
        this.selectUnifiedSkin(String(this.currentViewerShipId), skins[next].skinId);
        this.updateQaControls();
        return true;
      },
      isQaShipOpen() {
        return Boolean(this.qaModeEnabled && this.currentViewerShipId && document.getElementById("dockView")?.hidden === true);
      },
      qaOpenShip(shipId2) {
        const id = String(shipId2);
        const ids = this.qaShipIds();
        this.qaShipIndex = Math.max(0, ids.indexOf(id));
        const skins = this.unifiedSkinsForShip(id);
        const skin = this.preferredSkin(id, skins) || skins.find((item) => item.isDefault) || skins[0];
        if (skin) this.selectUnifiedSkin(id, skin.skinId);
        else this.loadDockPortraitFallback(id);
        this.updateQaControls();
        return Boolean(skin);
      },
      qaAutoEnableSpine(skin) {
        if (!this.qaModeEnabled || !skin || !["spine", "dual"].includes(skin.mode)) return;
        const revision = this.modeIntentRevision;
        const checkbox = document.getElementById("spineAnimationCheckbox");
        if (checkbox) checkbox.checked = true;
        this.setSpineAnimationEnabled(true, { persist: false, qa: true, revision });
      },
      toggleQaReportForm(show) {
        const form = document.getElementById("qaReportForm");
        if (form) form.hidden = !show;
        if (show) document.getElementById("qaReportDescription")?.focus();
      },
      saveQaReport() {
        const description = document.getElementById("qaReportDescription")?.value.trim();
        const category = document.getElementById("qaReportCategory")?.value || "";
        const validation = document.getElementById("qaReportValidation");
        const fail = (message) => {
          if (validation) {
            validation.textContent = message;
            validation.hidden = false;
          }
          document.getElementById("qaReportDescription")?.focus();
          return false;
        };
        if (!category && !description) return fail("Choose a category or describe the problem.");
        if (category === "other" && !description) return fail("Add a description for \u201C\u0414\u0440\u0443\u0433\u0430\u044F \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u0430\u201D.");
        if (validation) {
          validation.textContent = "";
          validation.hidden = true;
        }
        const id = String(this.currentViewerShipId || "");
        const skin = this.unifiedSkinsForShip(id).find((item) => item.skinId === String(this.currentUnifiedSkinId || "")) || null;
        const reference = this.qaReferenceValues();
        const record = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: (/* @__PURE__ */ new Date()).toISOString(),
          shipId: reference.shipId,
          shipName: this.fullDockNames?.[id] || this.dockNames?.[id] || skin?.displayName || id || null,
          skinId: reference.skinId,
          ...skin?.dualForm ? { sourceSkinIds: reference.sourceSkinIds } : {},
          ...skin?.dualForm ? { cubismSkinId: reference.cubismSkinId, spineSkinId: reference.spineSkinId } : {},
          skinName: skin?.displayName || null,
          prefab: reference.prefab,
          mode: reference.mode,
          category: category || null,
          description
        };
        const records = this.qaReports();
        records.push(record);
        preferences.setItem("manualQaReports", JSON.stringify(records));
        document.getElementById("qaReportDescription").value = "";
        document.getElementById("qaReportCategory").value = "";
        this.toggleQaReportForm(false);
        this.updateQaControls();
        return true;
      },
      qaReferenceValues() {
        const shipId2 = String(this.currentViewerShipId || "");
        const skin = this.unifiedSkinsForShip(shipId2).find(
          (item) => String(item.skinId) === String(this.currentUnifiedSkinId || "")
        ) || null;
        const skinId2 = skin?.skinId || null;
        const sourceSkinIds = skin?.sourceSkinIds || (skinId2 ? [skinId2] : []);
        const sourceDetail = skin?.dualForm ? ` sourceSkinIds=${sourceSkinIds.join(",")}` : "";
        return {
          shipId: shipId2 || null,
          skinId: skinId2,
          sourceSkinIds,
          cubismSkinId: skin?.cubismSkinId || null,
          spineSkinId: skin?.spineSkinId || null,
          prefab: skin?.prefab || null,
          mode: skin?.mode || (shipId2 ? "unprepared" : null),
          reference: `shipId=${shipId2 || "?"} skinId=${skinId2 || "?"}${sourceDetail} prefab=${skin?.prefab || "?"} type=${skin?.mode || (shipId2 ? "unprepared" : "?")}`
        };
      },
      async copyQaValue(kind) {
        const values = this.qaReferenceValues();
        const value = kind === "shipId" ? values.shipId : kind === "skinId" ? values.skinId : values.reference;
        if (!value) return false;
        try {
          await navigator.clipboard.writeText(String(value));
          return true;
        } catch (_) {
          const field = document.createElement("textarea");
          field.value = String(value);
          field.style.position = "fixed";
          field.style.opacity = "0";
          document.body.appendChild(field);
          field.select();
          const copied = document.execCommand("copy");
          field.remove();
          return copied;
        }
      },
      renderQaReports() {
        const container = document.getElementById("qaReportList");
        if (!container) return;
        const records = this.qaReports();
        container.hidden = records.length === 0;
        if (container.replaceChildren) container.replaceChildren();
        else container.innerHTML = "";
        for (const record of records) {
          const item = document.createElement("div");
          item.className = "qa-report-item";
          const summary = document.createElement("span");
          summary.textContent = `${record.shipName || record.shipId || "Unknown ship"} \xB7 ${record.skinName || record.skinId || "No skin"} \u2014 ${record.description}`;
          const remove = document.createElement("button");
          remove.type = "button";
          remove.textContent = "Delete";
          remove.addEventListener("click", () => {
            preferences.setItem("manualQaReports", JSON.stringify(this.qaReports().filter((value) => value.id !== record.id)));
            this.updateQaControls();
          });
          item.append(summary, remove);
          container.appendChild(item);
        }
      },
      exportQaReports() {
        const payload = { schemaVersion: 1, exportedAt: (/* @__PURE__ */ new Date()).toISOString(), reports: this.qaReports() };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `azurlane-viewer-qa-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
        link.click();
        URL.revokeObjectURL(url);
      }
    });
  }

  // src/viewer/live-model-lifetime.ts
  var pending2 = /* @__PURE__ */ new WeakMap();
  function trackMotions(controller) {
    const active = /* @__PURE__ */ new Set();
    pending2.set(controller, active);
    const trigger = controller.trigger.bind(controller);
    controller.trigger = async (...args) => {
      if (!pending2.has(controller)) return false;
      const motion = trigger(...args);
      active.add(motion);
      try {
        return await motion;
      } finally {
        active.delete(motion);
      }
    };
  }
  function releaseLiveModel(viewer) {
    const { nagamiController: controller, model } = viewer;
    viewer.nagamiController = null;
    viewer.model = null;
    if (model) {
      try {
        viewer.app.stage.removeChild(model);
      } catch {
      }
    }
    const destroy = () => {
      try {
        controller?.destroy();
      } catch {
      }
      try {
        model?.destroy({ children: true, texture: false, baseTexture: false });
      } catch {
      }
    };
    const active = controller && pending2.get(controller);
    if (controller) pending2.delete(controller);
    if (active?.size) void Promise.allSettled(active).then(destroy);
    else destroy();
  }

  // src/viewer/skin-transform.ts
  var DEFAULT_TRANSFORM = Object.freeze({ x: 0, y: 0, scale: 1 });
  var TRANSFORM_LIMITS = { x: [-2, 2], y: [-2, 2], scale: [0.1, 5] };
  function skinTransformKey(repository, ref, representation) {
    const identity = repository.resolvePresentation(ref)?.canonical ?? repository.getSkin(ref);
    if (!identity || ![identity.shipId, identity.skinId].every((id) => /^[0-9]{1,32}$/.test(id))) return null;
    return `skinTransform_aljp_${identity.shipId}_${identity.skinId}_${representation}`;
  }
  function parseSkinTransform(serialized) {
    if (!serialized || serialized.length > 256) return DEFAULT_TRANSFORM;
    try {
      const value = JSON.parse(serialized);
      if (!value || value.version !== 1 || Object.keys(value).length !== 4) return DEFAULT_TRANSFORM;
      const { x, y, scale } = value;
      if ([x, y, scale].every(Number.isFinite) && x >= -2 && x <= 2 && y >= -2 && y <= 2 && scale >= 0.1 && scale <= 5) {
        return { x, y, scale };
      }
    } catch {
    }
    return DEFAULT_TRANSFORM;
  }
  function composeSkinTransform(base, adjustment, width, height) {
    return {
      x: base.x + adjustment.x * width,
      y: base.y + adjustment.y * height,
      scale: base.scale * adjustment.scale
    };
  }

  // src/viewer/modes.ts
  function installModesMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      openDockShip(shipId2) {
        const id = this.canonicalViewerShipId(shipId2);
        if (id !== String(shipId2) && this.selectUnifiedSkin(id, shipId2)) return;
        const skins = this.unifiedSkinsForShip(id);
        const skin = this.preferredSkin(id, skins) || skins.find((item) => item.isDefault) || skins[0];
        if (skin) {
          this.selectUnifiedSkin(id, skin.skinId);
          return;
        }
        this.loadDockPortraitFallback(id);
      },
      selectUnifiedSkin(shipId2, skinId2) {
        const id = this.canonicalViewerShipId(shipId2);
        const legacy = this.shipAliases?.get(id);
        const requestedSkin = legacy && String(skinId2) === String(legacy.legacyShipId) ? legacy.skinId : String(skinId2);
        const skin = this.unifiedSkinsForShip(id).find((item) => item.skinId === requestedSkin || item.sourceSkinIds?.includes(requestedSkin));
        if (!skin) return false;
        this.transformEditor?.attach();
        this.viewerGeneration += 1;
        const modeIntentRevision = ++this.modeIntentRevision;
        this.currentUnifiedSkinId = skin.skinId;
        this.currentViewerShipId = id;
        this.stopSpinePainting();
        const animationControl = document.getElementById("spineAnimationControl");
        if (animationControl) animationControl.hidden = !["spine", "dual", "dualform"].includes(skin.mode);
        const dualFormModeControl = document.getElementById("dualFormModeControl");
        if (dualFormModeControl) dualFormModeControl.hidden = skin.mode !== "dualform";
        if (skin.mode !== "dualform") this.currentDualFormMode = null;
        if (skin.mode === "dualform") {
          this.selectDualFormMode(this.dualFormModeForSkin(id, skin.skinId));
          this.updateQaControls();
          return true;
        }
        if (animationControl) animationControl.hidden = skin.mode !== "spine" && skin.mode !== "dual";
        if (skin.mode === "live2d" && skin.folder) {
          this.currentStaticSkin = null;
          document.body.classList.remove("static-viewer-mode");
          document.getElementById("staticViewerPainting").hidden = true;
          document.getElementById("staticViewerNotice").hidden = true;
          document.querySelector(".Canvas").style.visibility = "visible";
          this.loadCharacter(skin.folder, skin);
          this.updateQaControls();
          return true;
        }
        if (skin.mode === "dual" && skin.folder && skin.staticAvailable && !(id === "960003" && skin.skinId === "9600032")) {
          this.currentStaticSkin = null;
          this.selectedDualSkinFolder = skin.folder;
          document.body.classList.remove("static-viewer-mode");
          this.showSpineAnimationControl("", "Static / Dynamic");
          const saved = preferences.getItem("spineAnimationEnabled_" + skin.skinId) !== "false";
          const checkbox = document.getElementById("spineAnimationCheckbox");
          if (checkbox) checkbox.checked = saved;
          if (saved) {
            Promise.resolve(this.loadCharacter(skin.folder, skin)).catch(() => {
              if (this.modeIntentRevision === modeIntentRevision && this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId) {
                this.showSpineAnimationControl("Live2D is unavailable. Showing the static illustration.", "Static / Dynamic");
                this.loadStaticShipSkin(id, skin);
                this.showSpineAnimationControl("Live2D is unavailable. Showing the static illustration.", "Static / Dynamic");
              }
            });
          } else {
            this.loadStaticShipSkin(id, skin);
            this.showSpineAnimationControl("", "Static / Dynamic");
          }
          this.updateQaControls();
          return true;
        }
        if (skin.mode === "dual" && skin.folder) {
          this.currentStaticSkin = null;
          this.selectedDualSkinFolder = skin.folder;
          document.body.classList.remove("static-viewer-mode");
          this.showSpineAnimationControl("", "Live2D / Dynamic");
          const saved = this.qaModeEnabled || preferences.getItem("spineAnimationEnabled_" + skin.skinId) === "true";
          const checkbox = document.getElementById("spineAnimationCheckbox");
          if (checkbox) checkbox.checked = saved;
          Promise.resolve(this.loadCharacter(skin.folder, skin)).then(() => {
            if (this.modeIntentRevision !== modeIntentRevision || this.currentViewerShipId !== id || this.currentUnifiedSkinId !== skin.skinId || document.getElementById("spineAnimationCheckbox")?.checked !== saved || !this.qaModeEnabled && preferences.getItem("spineAnimationEnabled_" + skin.skinId) === "true" !== saved) return;
            this.showSpineAnimationControl("", "Live2D / Dynamic");
            if (saved) this.setSpineAnimationEnabled(true, { persist: !this.qaModeEnabled, qa: this.qaModeEnabled });
          }).catch(() => {
            if (this.modeIntentRevision === modeIntentRevision && this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId) {
              this.showSpineAnimationControl("Live2D is unavailable.", "Live2D / Dynamic");
            }
          });
          this.updateQaControls();
          return true;
        }
        if (skin.mode === "spine") {
          this.loadStaticShipSkin(id, skin);
          this.showSpineAnimationControl();
          const saved = preferences.getItem("spineAnimationEnabled_" + skin.skinId) === "true";
          const checkbox = document.getElementById("spineAnimationCheckbox");
          if (this.qaModeEnabled) {
            if (checkbox) checkbox.checked = false;
            this.qaAutoEnableSpine(skin);
          } else {
            if (checkbox) checkbox.checked = saved;
            this.setSpineAnimationEnabled(saved);
          }
          this.updateQaControls();
          return true;
        }
        this.loadStaticShipSkin(id, skin);
        this.updateQaControls();
        return true;
      },
      canonicalViewerShipId(shipId2) {
        const id = String(shipId2);
        return this.dockCatalog?.find((row) => row.legacyShipId && String(row.legacyShipId) === id)?.shipId || id;
      },
      selectDualFormMode(mode) {
        const id = String(this.currentViewerShipId || "");
        const skin = this.unifiedSkinsForShip(id).find((item) => item.skinId === String(this.currentUnifiedSkinId || ""));
        if (!skin || skin.mode !== "dualform" || !DUALFORM_MODES.has(mode)) return false;
        this.transformEditor?.attach();
        const revision = ++this.modeIntentRevision;
        ++this.viewerGeneration;
        this.currentDualFormMode = mode;
        preferences.setItem(`dualFormMode_${id}_${skin.skinId}`, mode);
        this.stopSpinePainting();
        const modeControl = document.getElementById("dualFormModeControl");
        const modeSelect = document.getElementById("dualFormModeSelect");
        if (modeControl) modeControl.hidden = false;
        if (modeSelect) modeSelect.value = mode;
        this.showSpineAnimationControl("", "Static / Live2D / Spine");
        if (mode === "static") {
          this.loadStaticShipSkin(id, skin);
          this.showSpineAnimationControl("", "Static / Live2D / Spine");
          return true;
        }
        if (mode === "live2d") {
          this.currentStaticSkin = null;
          document.body.classList.remove("static-viewer-mode");
          document.getElementById("staticViewerPainting").hidden = true;
          document.getElementById("staticViewerNotice").hidden = true;
          document.querySelector(".Canvas").style.visibility = "visible";
          const isCurrent = () => this.modeIntentRevision === revision && this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId && this.currentDualFormMode === mode;
          const fallbackToStatic = () => {
            if (!isCurrent()) return;
            this.currentDualFormMode = "static";
            preferences.setItem(`dualFormMode_${id}_${skin.skinId}`, "static");
            const currentSelect = document.getElementById("dualFormModeSelect");
            if (currentSelect) currentSelect.value = "static";
            this.setDualFormLegacyCheckboxHidden(true);
            this.loadStaticShipSkin(id, skin);
            this.showSpineAnimationControl("Live2D unavailable. Showing Static.", "Static / Live2D / Spine");
          };
          let loadResult;
          try {
            loadResult = this.loadCharacter(skin.folder, skin);
          } catch (_) {
            fallbackToStatic();
            return true;
          }
          Promise.resolve(loadResult).then(() => {
            if (isCurrent()) this.showSpineAnimationControl("", "Static / Live2D / Spine");
          }).catch(() => fallbackToStatic());
          return true;
        }
        this.loadStaticShipSkin(id, skin);
        this.currentDualFormMode = "spine";
        const checkbox = document.getElementById("spineAnimationCheckbox");
        if (checkbox) checkbox.checked = false;
        this.setSpineAnimationEnabled(true, { persist: false, dualForm: true, revision });
        return true;
      },
      showSpineAnimationControl(message = "", label = "Animation") {
        const control = document.getElementById("spineAnimationControl");
        const status2 = document.getElementById("spineAnimationStatus");
        const labelNode = document.getElementById("spineAnimationLabel");
        const legacyToggle = document.getElementById("spineAnimationLegacyToggle");
        if (control) control.hidden = false;
        if (status2) status2.textContent = message;
        if (labelNode) labelNode.textContent = label;
        if (legacyToggle) legacyToggle.hidden = this.currentDualFormMode !== null && this.currentDualFormMode !== void 0;
      },
      setDualFormLegacyCheckboxHidden(hidden) {
        const legacyToggle = document.getElementById("spineAnimationLegacyToggle");
        const checkbox = document.getElementById("spineAnimationCheckbox");
        if (legacyToggle) legacyToggle.hidden = Boolean(hidden);
        if (hidden && checkbox) checkbox.checked = false;
      },
      stopSpinePainting() {
        if (this.spinePainting) {
          this.spinePainting.dispose();
          this.spinePainting = null;
        }
        this.spinePaintingEnabled = false;
        const checkbox = document.getElementById("spineAnimationCheckbox");
        if (checkbox) checkbox.checked = false;
        this.setDualFormLegacyCheckboxHidden(this.currentDualFormMode !== null && this.currentDualFormMode !== void 0);
        const canvas = this.app?.view;
        if (canvas) canvas.style.visibility = "";
        const control = document.getElementById("spineAnimationControl");
        if (control) control.hidden = true;
      },
      resolveGoldenHindFolder() {
        const selected = (this.dockCatalog || []).find(
          (item) => String(item.shipId) === "960003" && String(item.skinId) === "9600032" && typeof item.folder === "string" && item.folder
        );
        return selected?.folder || this.selectedDualSkinFolder || null;
      },
      setSpineAnimationEnabled(enabled, options = {}) {
        const generation = ++this.viewerGeneration;
        const modeIntentRevision = ++this.modeIntentRevision;
        const skinId2 = String(this.currentUnifiedSkinId || "");
        const isLaffeySpine = this.currentViewerShipId === "10117" && skinId2 === "131172";
        const isGoldenHindDual = this.currentViewerShipId === "960003" && skinId2 === "9600032";
        const selectedSkin = this.unifiedSkinsForShip(this.currentViewerShipId || "").find((item) => item.skinId === skinId2);
        const isStaticDynamic = selectedSkin?.staticAvailable === true && selectedSkin.dynamicAvailable === true && selectedSkin.mode === "dual" && Boolean(selectedSkin.folder) && !isGoldenHindDual;
        const isDualFormSpine = selectedSkin?.mode === "dualform" && this.currentDualFormMode === "spine" && Boolean(selectedSkin.spinePrefab);
        const isImportedSpine = selectedSkin?.mode === "spine" && selectedSkin.prefab || isDualFormSpine;
        const checkbox = document.getElementById("spineAnimationCheckbox");
        if (!isLaffeySpine && !isGoldenHindDual && !isImportedSpine && !isStaticDynamic) {
          if (checkbox) checkbox.checked = false;
          return;
        }
        this.transformEditor?.attach();
        const on = Boolean(enabled);
        if (checkbox) checkbox.checked = isDualFormSpine ? false : on;
        if (options.persist !== false) preferences.setItem("spineAnimationEnabled_" + skinId2, String(on));
        const controlLabel = isDualFormSpine ? "Static / Live2D / Spine" : isStaticDynamic ? "Static / Dynamic" : isGoldenHindDual ? "Live2D / Dynamic" : "Animation";
        this.showSpineAnimationControl(on ? isStaticDynamic ? "Loading local Dynamic model\u2026" : "Loading local Spine animation\u2026" : "", controlLabel);
        this.spinePaintingEnabled = on;
        if (isStaticDynamic) {
          const fallbackShipId = String(this.currentViewerShipId);
          if (!on) {
            this.stopSpinePainting();
            this.stopStaticViewerPlayback();
            this.loadStaticShipSkin(fallbackShipId, selectedSkin);
            this.showSpineAnimationControl("", "Static / Dynamic");
            return;
          }
          Promise.resolve(this.loadCharacter(selectedSkin.folder, selectedSkin)).then(() => {
            if (this.modeIntentRevision === modeIntentRevision && this.currentViewerShipId === fallbackShipId && this.currentUnifiedSkinId === skinId2) {
              this.showSpineAnimationControl("", "Static / Dynamic");
            }
          }).catch(() => {
            if (this.modeIntentRevision === modeIntentRevision && this.currentUnifiedSkinId === skinId2) {
              this.showSpineAnimationControl("Live2D is unavailable. Showing the static illustration.", "Static / Dynamic");
              this.loadStaticShipSkin(fallbackShipId, selectedSkin);
              this.showSpineAnimationControl("Live2D is unavailable. Showing the static illustration.", "Static / Dynamic");
            }
          });
          return;
        }
        if (!on) {
          this.stopSpinePainting();
          this.stopStaticViewerPlayback();
          if (options.persist !== false) preferences.setItem("spineAnimationEnabled_" + skinId2, "false");
          if (isGoldenHindDual) {
            const folder = this.resolveGoldenHindFolder();
            if (!folder) {
              this.fallbackSpinePainting("Golden Hind Live2D package is unavailable.");
              return;
            }
            Promise.resolve(this.loadCharacter(folder, selectedSkin)).then(() => {
              if (this.modeIntentRevision === modeIntentRevision && this.currentViewerShipId === "960003" && this.currentUnifiedSkinId === "9600032" && document.getElementById("spineAnimationCheckbox")?.checked === false && preferences.getItem("spineAnimationEnabled_9600032") !== "true") {
                this.showSpineAnimationControl("", "Live2D / Dynamic");
              }
            }).catch(() => {
              if (this.modeIntentRevision === modeIntentRevision) {
                this.showSpineAnimationControl("Live2D is unavailable.", "Live2D / Dynamic");
              }
            });
            return;
          }
          const painting2 = document.getElementById("staticViewerPainting");
          if (painting2) painting2.hidden = false;
          document.querySelector(".Canvas").style.visibility = "hidden";
          this.attachStaticTransform(this.currentViewerShipId, skinId2);
          this.showSpineAnimationControl();
          if (options.qa && this.currentUnifiedSkinId === skinId2) this.qaOpenShip(this.qaShipIds()[this.qaShipIndex]);
          return;
        }
        const adapterClass = window.SpinePaintingAdapter;
        if (!adapterClass) {
          this.fallbackSpinePainting("Spine adapter is unavailable.");
          return;
        }
        if (isGoldenHindDual) {
          this.stopStaticViewerPlayback();
          const folder = this.resolveGoldenHindFolder();
          if (!folder) {
            this.fallbackSpinePainting("Golden Hind Dynamic resources are unavailable.");
            return;
          }
          this.clearModelForStaticView();
          this.currentCharFolder = folder;
          this.currentStaticSkin = null;
          this.spinePaintingEnabled = true;
          if (checkbox) checkbox.checked = true;
          document.body.classList.remove("static-viewer-mode");
        }
        const importedPackage = isImportedSpine ? this.spineCatalog?.get(String(isDualFormSpine ? selectedSkin.spinePrefab : selectedSkin.prefab)) : null;
        if (isImportedSpine && !importedPackage) {
          this.fallbackSpinePainting("Spine package catalog is unavailable.");
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.className = "spine-painting-canvas";
        canvas.setAttribute("aria-hidden", "true");
        document.querySelector(".Canvas").appendChild(canvas);
        const descriptor = isImportedSpine ? {
          layers: importedPackage.layers,
          animation: "normal",
          loop: true,
          camera: { fitBounds: true, zoomFactor: 0.85, invertY: false, padding: 0.88 }
        } : isGoldenHindDual ? window.SpinePaintingDescriptors?.goldenHind : window.SpinePaintingDescriptors?.laffey;
        const assetRoot = isImportedSpine ? `./assets/${importedPackage.folder}/` : isGoldenHindDual ? "./assets/spine-probe/jinluhao_4/" : "./assets/spine-probe/lafei_12/";
        const adapter = new adapterClass(canvas, assetRoot, descriptor);
        const transformKey2 = this.transformKey(this.currentViewerShipId, skinId2, "spine");
        if (transformKey2) adapter.setUserTransform?.(parseSkinTransform(preferences.getItem(transformKey2)));
        this.spinePainting = adapter;
        adapter.onContextLost = () => {
          if (this.viewerGeneration === generation && this.spinePainting === adapter) {
            this.fallbackSpinePainting("WebGL was lost. Showing the static illustration.");
          }
        };
        document.querySelector(".Canvas").style.visibility = "visible";
        if (this.app?.view) this.app.view.style.visibility = "hidden";
        const painting = document.getElementById("staticViewerPainting");
        if (painting) painting.hidden = true;
        adapter.start().then(() => {
          if (this.viewerGeneration !== generation || this.spinePainting !== adapter || !this.spinePaintingEnabled) {
            adapter.dispose();
            return;
          }
          if (transformKey2) this.transformEditor?.attach({
            key: transformKey2,
            render: () => adapter.setUserTransform(this.transformEditor.value)
          });
          this.showSpineAnimationControl("Spine 3.8.99 \xB7 normal loop", controlLabel);
        }).catch((error) => {
          if (this.viewerGeneration !== generation || this.spinePainting !== adapter) return;
          console.warn("Laffey Spine animation unavailable. Showing the static JP illustration.", error);
          this.fallbackSpinePainting("Animation unavailable. Showing the static illustration.");
        });
      },
      fallbackSpinePainting(message) {
        this.transformEditor?.attach();
        const modeIntentRevision = ++this.modeIntentRevision;
        const isGoldenHindDual = this.currentViewerShipId === "960003" && String(this.currentUnifiedSkinId) === "9600032";
        this.stopSpinePainting();
        if (!this.qaModeEnabled) {
          preferences.setItem("spineAnimationEnabled_" + String(this.currentUnifiedSkinId || ""), "false");
        }
        const checkbox = document.getElementById("spineAnimationCheckbox");
        if (checkbox) checkbox.checked = false;
        if (isGoldenHindDual) {
          const folder = this.resolveGoldenHindFolder();
          if (!folder) {
            this.showSpineAnimationControl(message, "Live2D / Dynamic");
            return;
          }
          Promise.resolve(this.loadCharacter(folder)).then(() => {
            if (this.modeIntentRevision === modeIntentRevision && this.currentViewerShipId === "960003" && this.currentUnifiedSkinId === "9600032") {
              this.showSpineAnimationControl(message, "Live2D / Dynamic");
            }
          }).catch(() => {
          });
          return;
        }
        const painting = document.getElementById("staticViewerPainting");
        if (painting) painting.hidden = false;
        document.querySelector(".Canvas").style.visibility = "hidden";
        this.attachStaticTransform(this.currentViewerShipId, this.currentUnifiedSkinId);
        this.showSpineAnimationControl(
          message,
          this.currentViewerShipId === "960003" && String(this.currentUnifiedSkinId) === "9600032" ? "Live2D / Dynamic" : "Animation"
        );
      },
      stopStaticViewerPlayback() {
        this.stopCurrentAudio();
        this.clearQuotePlayback();
      },
      clearModelForStaticView() {
        this.transformEditor?.attach();
        this.liveTransformKey = null;
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopSpinePainting();
        this.app?.stop?.();
        if (this._nagamiTicker) {
          this.app.ticker.remove(this._nagamiTicker);
          this._nagamiTicker = null;
        }
        releaseLiveModel(this);
      },
      loadStaticShipSkin(shipId2, skin) {
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopStaticViewerPlayback();
        this.voiceIndex = {};
        this.localVoiceMode = false;
        this.localVoiceMetadata = null;
        this.clearModelForStaticView();
        this.currentCharFolder = null;
        this.currentStaticSkin = skin;
        this.currentStaticShipId = String(shipId2);
        this.currentSubtitles = Object.fromEntries((skin.voices || []).map((voice) => [voice.key, voice.text || ""]));
        this.currentStates = null;
        this.paramOverrides = {};
        document.querySelector(".Canvas").style.visibility = "hidden";
        const painting = document.getElementById("staticViewerPainting");
        const notice = document.getElementById("staticViewerNotice");
        const full = (this.staticSkinCatalog || []).find((ship) => String(ship.shipId) === String(shipId2));
        painting.onerror = () => {
          this.recordResourceRuntimeError?.({ action: "static-painting", resourcePath: skin.imagePath || "", stage: "image-load", errorCode: "image-error" }, {
            shipId: String(shipId2),
            skinId: String(skin.skinId || ""),
            mode: "static"
          });
          if (this.currentStaticSkin !== skin) return;
          painting.removeAttribute("src");
          painting.alt = "";
          painting.hidden = true;
          if (!this.spinePainting) this.transformEditor?.attach();
          notice.textContent = "The full-size JP skin illustration is unavailable locally.";
          notice.hidden = false;
        };
        if (skin.imageAvailable && skin.imagePath) {
          painting.src = "./" + skin.imagePath;
          painting.alt = skin.displayName;
          painting.hidden = false;
          notice.hidden = true;
        } else {
          painting.removeAttribute("src");
          painting.alt = "";
          painting.hidden = true;
          notice.textContent = "The full-size JP skin illustration is unavailable locally.";
          notice.hidden = false;
        }
        this.attachStaticTransform(shipId2, skin.skinId);
        document.body.classList.add("static-viewer-mode");
        this.updateRarityBadge(null);
        this.populateShipSkinSelect(shipId2);
        const animationTab = document.getElementById("tab-animations");
        if (animationTab?.classList.contains("active")) {
          document.querySelector('[data-tab="tab-viewer"]')?.click();
        }
        this.buildQuotesGrid();
        this.updateStaticViewerTitle(full?.name || this.fullDockNames?.[shipId2] || skin.displayName);
        this.hideDock();
        return true;
      },
      loadDockPortraitFallback(shipId2) {
        const fallback = (this.fullDockCatalog || []).find((ship) => String(ship.shipId) === String(shipId2));
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopStaticViewerPlayback();
        this.clearModelForStaticView();
        this.currentStaticSkin = { voices: [] };
        this.currentCharFolder = null;
        this.currentViewerShipId = String(shipId2);
        this.currentUnifiedSkinId = "";
        this.voiceIndex = {};
        this.localVoiceMode = false;
        this.localVoiceMetadata = null;
        this.currentSubtitles = {};
        this.currentStates = null;
        this.paramOverrides = {};
        document.querySelector(".Canvas").style.visibility = "hidden";
        const painting = document.getElementById("staticViewerPainting");
        const notice = document.getElementById("staticViewerNotice");
        painting.removeAttribute("src");
        painting.alt = "";
        painting.hidden = true;
        notice.textContent = fallback ? "The full-size JP skin illustration is unavailable locally." : "No full-size JP skin illustration is available for this entry.";
        notice.hidden = false;
        document.body.classList.add("static-viewer-mode");
        this.populateShipSkinSelect(shipId2);
        this.buildQuotesGrid();
        this.updateStaticViewerTitle(this.fullDockNames?.[shipId2] || fallback?.displayName || shipId2);
        this.hideDock();
      },
      updateStaticViewerTitle(name) {
        const button = document.getElementById("openCharModalBtn");
        if (button) button.textContent = name;
      },
      hideDock() {
        const dock = document.getElementById("dockView");
        const back = document.getElementById("dockBackBtn");
        if (dock && !dock.hidden) {
          this.dockState?.saveScroll();
          this.dockScrollTop = dock.scrollTop;
          dock.hidden = true;
        }
        if (back) back.hidden = false;
        this.updateQaControls();
      },
      showDock() {
        this.viewerGeneration += 1;
        this.modeIntentRevision += 1;
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.clearModelForStaticView();
        this.currentStaticSkin = null;
        this.toggleQaReportForm(false);
        document.body.classList.remove("static-viewer-mode");
        document.getElementById("staticViewerPainting").hidden = true;
        document.getElementById("staticViewerNotice").hidden = true;
        const dock = document.getElementById("dockView");
        const back = document.getElementById("dockBackBtn");
        if (dock) {
          this.refreshDockPreferences?.();
          dock.hidden = false;
          if (this.dockState) this.dockState.restoreScroll();
          else dock.scrollTop = this.dockScrollTop ?? 0;
        }
        if (back) back.hidden = true;
        this.updateRarityBadge(null);
        this.updateQaControls();
        if (!document.getElementById("dockGrid")?.childElementCount) this.buildDockCatalog();
      },
      updateRarityBadge(shipId2) {
        const badge = document.getElementById("shipRarityBadge");
        if (!badge) return;
        const rarity = this.dockShipMeta?.[String(shipId2)]?.rarity;
        const labels2 = { 6: "UR", 5: "SSR", 4: "SR", 3: "R", 2: "N" };
        const label = labels2[Number(rarity)];
        badge.textContent = label || "";
        badge.hidden = !label;
      }
    });
  }

  // src/viewer/selector.ts
  function installSelectorMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      filterCharacterListForCurrentShip() {
        const current = this.dockCatalog.find((item) => item.folder === this.currentCharFolder);
        const allowed = new Set(current ? window.DockCatalog.skinsForShip(this.dockCatalog, current.shipId).map((item) => item.folder) : []);
        this.selectCharacter?.querySelectorAll(".skin-card-wrap").forEach((wrap) => {
          const folder = wrap.querySelector('input[name="selectedCharacter"]')?.value;
          wrap.style.display = allowed.has(folder) ? "flex" : "none";
        });
        const alphaBar = document.getElementById("alphaFilterBar");
        if (alphaBar) alphaBar.hidden = true;
      },
      buildCharacterList() {
        if (!this.selectCharacter || typeof charData === "undefined") return;
        this.selectCharacter.innerHTML = "";
        let favs = [];
        try {
          favs = JSON.parse(preferences.getItem("favoriteSkins") || "[]");
        } catch (_) {
          favs = [];
        }
        const bgSet = new Set(
          (typeof backgroundData !== "undefined" ? backgroundData : []).map((fn) => fn.replace(/\.(png|jpg|jpeg|webp)$/i, "").toLowerCase())
        );
        Object.entries(charData).forEach(([displayName, folder]) => {
          const parts = displayName.split(" - ");
          const shipName = parts[0] || displayName;
          const skinName = parts.slice(1).join(" - ") || "Default";
          const wrap = document.createElement("div");
          wrap.className = "skin-card-wrap";
          wrap.dataset.ship = shipName.toLowerCase();
          wrap.dataset.search = displayName.toLowerCase();
          const header = document.createElement("div");
          header.className = "skin-ship-header";
          header.textContent = shipName;
          const card = document.createElement("label");
          card.className = "skin-card";
          if (folder === this.currentCharFolder) card.classList.add("selected");
          const radio = document.createElement("input");
          radio.type = "radio";
          radio.name = "selectedCharacter";
          radio.value = folder;
          radio.checked = folder === this.currentCharFolder;
          const thumbBox = document.createElement("div");
          thumbBox.className = "skin-thumb-box";
          const badges = document.createElement("div");
          badges.className = "skin-badges";
          badges.innerHTML = `<span class="skin-badge">L2D</span>` + (bgSet.has(folder.toLowerCase()) ? `<span class="skin-badge">BG</span>` : "");
          const favBtn = document.createElement("button");
          favBtn.type = "button";
          favBtn.className = "skin-fav-btn" + (favs.includes(folder) ? " active" : "");
          favBtn.textContent = favs.includes(folder) ? "\u2605" : "\u2606";
          favBtn.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const idx = favs.indexOf(folder);
            if (idx >= 0) {
              favs.splice(idx, 1);
            } else {
              favs.push(folder);
            }
            preferences.setItem("favoriteSkins", JSON.stringify(favs));
            favBtn.classList.toggle("active", idx < 0);
            favBtn.textContent = idx < 0 ? "\u2605" : "\u2606";
          });
          const img = document.createElement("img");
          img.alt = displayName;
          img.loading = "lazy";
          const candidates = [
            `./assets/${folder}/icon.png`,
            `./assets/${folder}/icon.webp`,
            `./assets/${folder}/icon.jpg`,
            `./assets/${folder}/icon.jpeg`
          ];
          let cIdx = 0;
          img.onerror = () => {
            cIdx += 1;
            if (cIdx < candidates.length) {
              img.src = candidates[cIdx];
            } else {
              img.onerror = null;
            }
          };
          img.src = candidates[0];
          thumbBox.appendChild(badges);
          thumbBox.appendChild(favBtn);
          thumbBox.appendChild(img);
          const title = document.createElement("div");
          title.className = "skin-title";
          title.textContent = skinName;
          card.appendChild(radio);
          card.appendChild(thumbBox);
          card.appendChild(title);
          wrap.appendChild(header);
          wrap.appendChild(card);
          this.selectCharacter.appendChild(wrap);
        });
        this.selectCharacter.addEventListener("change", (e) => {
          if (e.target.name !== "selectedCharacter") return;
          this.selectCharacter.querySelectorAll(".skin-card").forEach((c) => c.classList.remove("selected"));
          const activeCard = e.target.closest(".skin-card");
          if (activeCard) activeCard.classList.add("selected");
          this.loadCharacter(e.target.value);
          const modal = document.getElementById("charModal");
          if (modal) modal.classList.remove("open");
        });
      },
      async buildQuotesGrid() {
        const grid = document.getElementById("quotesGrid");
        if (!grid) return;
        grid.innerHTML = "";
        if (this.currentStaticSkin) {
          const quoteStatus2 = document.getElementById("viewerQuoteStatus");
          if (quoteStatus2) quoteStatus2.hidden = true;
          const session = this.voiceSession;
          const skin = this.currentStaticSkin;
          const candidates = skin.voices || [];
          const checked = await Promise.all(candidates.map(async (voice) => {
            if (!voice.available || !/^assets\/static-skins\/audio\/(?:[\w-]+\/)*[\w-]+\.(?:ogg|wav)$/.test(voice.audioPath)) return null;
            try {
              const response = await fetch("./" + voice.audioPath, { method: "HEAD", cache: "no-store" });
              return response.ok && response.headers.get("Content-Length") !== "0" ? voice : null;
            } catch (_) {
              return null;
            }
          }));
          if (session !== this.voiceSession || skin !== this.currentStaticSkin) return;
          const voices = checked.filter(Boolean);
          if (quoteStatus2 && voices.length < candidates.length) {
            quoteStatus2.hidden = false;
            quoteStatus2.textContent = "Some local Japanese voices are unavailable.";
          }
          for (const voice of voices) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = voice.specific ? "quote-card skin-specific" : "quote-card";
            button.dataset.voice = voice.key;
            const label = document.createElement("span");
            const action = QUOTE_BUTTONS.find((item) => item.motion === voice.key);
            label.textContent = action?.label || voice.key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
            const progress = document.createElement("div");
            progress.className = "quote-progress";
            button.append(label, progress);
            button.addEventListener("click", () => {
              if (session !== this.voiceSession) return;
              this.playAudioSource("./" + voice.audioPath, button, () => {
                quoteStatus2.hidden = false;
                quoteStatus2.textContent = "This Japanese voice file could not be played locally.";
              }, voice.text, { shipId: String(this.currentStaticShipId || ""), skinId: String(voice.sourceSkinId || skin.skinId || ""), mode: "static" });
            });
            grid.appendChild(button);
          }
          const heading2 = document.querySelector(".quotes-header .sec-title");
          if (heading2) heading2.textContent = "Quotes";
          const legend2 = document.querySelector(".quotes-legend");
          if (legend2) legend2.hidden = false;
          const localHeading2 = document.querySelector(".local-voice-heading");
          if (localHeading2) localHeading2.hidden = true;
          const localGrid = document.getElementById("localVoiceGrid");
          if (localGrid) localGrid.hidden = true;
          if (!voices.length) {
            const empty = document.createElement("p");
            empty.textContent = "No prepared Japanese voice data for this skin.";
            grid.appendChild(empty);
          }
          return;
        }
        const heading = document.querySelector(".quotes-header .sec-title");
        if (heading) heading.textContent = "Quotes";
        const quoteStatus = document.getElementById("viewerQuoteStatus");
        if (quoteStatus) quoteStatus.hidden = true;
        const legend = document.querySelector(".quotes-legend");
        if (legend) legend.hidden = false;
        const localHeading = document.querySelector(".local-voice-heading");
        if (localHeading) localHeading.hidden = !this.localVoiceMode;
        const defs = this.model && this.model.internalModel && this.model.internalModel.motionManager.definitions || {};
        const motionKeys = Object.keys(defs).map((k) => k.toLowerCase());
        QUOTE_BUTTONS.forEach((item) => {
          const btn = document.createElement("button");
          btn.className = "quote-card";
          btn.dataset.motion = item.motion.toLowerCase();
          const mLow = item.motion.toLowerCase();
          const isSkinSpecific = motionKeys.includes(mLow) || motionKeys.includes(mLow + "_ex") || mLow === "get" && motionKeys.includes("unlock");
          if (isSkinSpecific) {
            btn.classList.add("skin-specific");
          }
          btn.innerHTML = `<span>${item.label}</span><div class="quote-progress"></div>`;
          btn.addEventListener("click", () => {
            this.startAnimation(item.motion);
          });
          grid.appendChild(btn);
        });
      },
      buildLocalVoiceGrid() {
        const grid = document.getElementById("localVoiceGrid");
        const status2 = document.getElementById("localVoiceStatus");
        if (!grid) return;
        grid.replaceChildren();
        const cues = this.localVoiceMetadata?.cues;
        const heading = status2?.closest(".local-voice-heading");
        const available = this.localVoiceMode && Array.isArray(cues) && this.localVoiceMetadata?.language === "ja-JP";
        grid.hidden = !available;
        if (heading) heading.hidden = !available;
        if (!available) {
          if (status2) status2.textContent = "No local Japanese WAV package loaded.";
          return;
        }
        let playableCount = 0;
        for (const cue of cues) {
          if (!cue || typeof cue.bank !== "string" || typeof cue.cue !== "string" || cue.file !== `sounds/${cue.bank}/${cue.cue}.wav` || !/^[a-z0-9_-]+$/i.test(cue.bank) || !/^[a-z0-9_-]+$/i.test(cue.cue)) {
            continue;
          }
          const button = document.createElement("button");
          button.type = "button";
          button.className = "quote-card local-voice-card";
          button.dataset.voice = `${cue.bank}/${cue.cue}`;
          const label = document.createElement("span");
          label.textContent = cue.cue;
          const bank = document.createElement("span");
          bank.className = "voice-bank";
          bank.textContent = cue.bank;
          const progress = document.createElement("div");
          progress.className = "quote-progress";
          button.append(label, bank, progress);
          button.addEventListener("click", () => this.playLocalVoice(cue, button));
          grid.appendChild(button);
          playableCount += 1;
        }
        if (status2) {
          const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
          status2.textContent = playableCount ? `${playableCount} WAV clips \xB7 ${mappings.confirmed} confirmed, ${mappings.derived} inferred` : "No valid local Japanese WAV clips found.";
        }
      }
    });
  }

  // src/viewer/audio.ts
  function installAudioMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      clearQuotePlayback() {
        document.querySelectorAll(".quote-card").forEach((card) => {
          card.classList.remove("playing");
          const bar = card.querySelector(".quote-progress");
          if (bar) bar.style.width = "0%";
        });
      },
      stopCurrentAudio() {
        this.renderSubtitle("");
        const audio = this.currentAudio;
        if (!audio) return;
        this.currentAudio = null;
        audio.pause();
        audio.currentTime = 0;
        this.clearQuotePlayback();
      },
      playAudioSource(source, activeCard, onRejected = null, transcript = "", resourceContext = null) {
        const originatingContext = resourceContext || this.resourceRuntimeContext?.() || { shipId: "", skinId: "", mode: "" };
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        if (activeCard) activeCard.classList.add("playing");
        const audio = new Audio(source);
        this.lastAudioSource = source;
        audio.volume = this.voiceVolume;
        this.currentAudio = audio;
        let settled = false;
        const finish2 = (rejected = false) => {
          if (settled) return;
          settled = true;
          if (rejected) {
            this.recordResourceRuntimeError?.({ action: "voice-playback", resourcePath: source, stage: audio.error ? "decode-or-load" : "playback", errorCode: audio.error?.code || "play-rejected" }, originatingContext);
          }
          if (this.currentAudio !== audio) return;
          if (activeCard) {
            activeCard.classList.remove("playing");
            const bar = activeCard.querySelector(".quote-progress");
            if (bar) bar.style.width = "0%";
          }
          this.currentAudio = null;
          this.renderSubtitle("");
          if (rejected) {
            if (onRejected) onRejected(audio.error?.code || null);
            else {
              const status2 = document.getElementById("viewerQuoteStatus");
              if (status2) {
                status2.hidden = false;
                status2.textContent = `Voice playback failed for this local audio file (${audio.error?.code || "play rejected"}).`;
              }
            }
          }
        };
        audio.addEventListener("playing", () => {
          if (transcript && this.currentAudio === audio) this.renderSubtitle(transcript);
        });
        audio.addEventListener("timeupdate", () => {
          if (this.currentAudio !== audio) return;
          if (activeCard && audio.duration > 0) {
            const bar = activeCard.querySelector(".quote-progress");
            if (bar) bar.style.width = `${Math.min(100, audio.currentTime / audio.duration * 100)}%`;
          }
        });
        audio.addEventListener("ended", () => finish2());
        audio.addEventListener("error", () => finish2(true));
        try {
          const playResult = audio.play();
          if (playResult && typeof playResult.catch === "function") {
            playResult.catch(() => finish2(true));
          }
        } catch (_) {
          finish2(true);
        }
        return audio;
      },
      playLocalVoice(cue, button) {
        const relative = cue && cue.file;
        if (!this.localVoiceMetadata || typeof relative !== "string" || !/^sounds\/[a-z0-9_-]+\/[a-z0-9_-]+\.wav$/i.test(relative) || relative !== `sounds/${cue.bank}/${cue.cue}.wav`) {
          return;
        }
        const source = `./assets/${this.currentCharFolder}/${relative}`;
        const status2 = document.getElementById("localVoiceStatus");
        if (status2) {
          const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
          status2.textContent = `${this.localVoiceMetadata.cues.length} WAV clips \xB7 ${mappings.confirmed} confirmed, ${mappings.derived} inferred`;
        }
        this.playAudioSource(source, button, () => {
          if (status2) status2.textContent = "Playback failed. Check Edge audio permissions and try again.";
        });
      },
      playNapoliActionVoice(action, activeCard = null) {
        const name = typeof action === "string" ? action.toLowerCase() : "";
        if (!this.localVoiceMode || !name || /^idle\d*$/.test(name) || name === "effect") return;
        const mapping = window.NapoliVoiceMap?.resolve(name, this.localVoiceMetadata);
        if (!mapping || this.voiceVolume <= 0) {
          this.stopCurrentAudio();
          this.clearQuotePlayback();
          return;
        }
        const card = activeCard || Array.from(document.querySelectorAll(".quote-card[data-motion]")).find((item) => item.dataset.motion === name) || null;
        this.playLocalVoice(mapping.cue, card);
      },
      playActionVoice(name, activeCard = null) {
        if (this.localVoiceMode) return this.playNapoliActionVoice(name, activeCard);
        const base = name.replace(/_ex$/, "");
        if (!base || /^(idle\d*|effect)$/.test(base)) return;
        const oath = name.endsWith("_ex") || document.getElementById("oathModeCheckbox")?.checked;
        const cue = oath && this.voiceIndex[base + "_ex"] || this.voiceIndex[base];
        const staticVoice = typeof cue === "string" && /^[a-z0-9_-]+$/i.test(cue) ? null : this.staticVoiceForAction?.(oath ? base + "_ex" : base) || this.staticVoiceForAction?.(base);
        if (this.voiceVolume <= 0 || !staticVoice && (typeof cue !== "string" || !/^[a-z0-9_-]+$/i.test(cue))) {
          this.stopCurrentAudio();
          this.clearQuotePlayback();
          return;
        }
        const card = activeCard || document.querySelector(`.quote-card[data-motion="${base}"]`);
        const folder = String(this.currentCharFolder || "");
        const source = staticVoice ? "./" + staticVoice.audioPath : `./assets/${folder}/sounds/${cue}.ogg`;
        this.playAudioSource(source, card, () => {
          const status2 = document.getElementById("viewerQuoteStatus");
          if (status2) {
            status2.hidden = false;
            status2.textContent = "This local Japanese voice file could not be played.";
          }
        }, staticVoice?.text || "", staticVoice ? {
          shipId: String(this.currentViewerShipId || ""),
          skinId: String(staticVoice.sourceSkinId || this.currentUnifiedSkinId || ""),
          mode: "static-voice"
        } : null);
      },
      staticVoiceForAction(action) {
        const shipId2 = String(this.currentViewerShipId || "");
        const skinId2 = String(this.currentUnifiedSkinId || "");
        const ship = this.staticSkinCatalog?.find((item) => String(item.shipId) === shipId2);
        const skin = ship?.skins?.find((item) => String(item.skinId) === skinId2);
        if (!ship || !skin) return null;
        const base = ship.skins?.find((item) => item.isDefault === true);
        const ownVoices = (skin.voices || []).filter((voice) => voice.key === action).map((voice) => ({ ...voice, sourceSkinId: skin.skinId }));
        const inheritedVoices = base && base !== skin ? (base.voices || []).filter((voice) => voice.key === action).map((voice) => ({ ...voice, sourceSkinId: base.skinId })) : [];
        return [...ownVoices, ...inheritedVoices].find((voice) => voice.available === true && typeof voice.audioPath === "string" && /^assets\/static-skins\/audio\/(?:[\w-]+\/)*[\w-]+\.(?:ogg|wav)$/i.test(voice.audioPath)) || null;
      }
    });
  }

  // src/viewer/interaction.ts
  function installInteractionMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      updateHitboxOverlay() {
        const cb = document.getElementById("showHitboxesCheckbox");
        let overlay = document.getElementById("l2d-hitbox-overlay");
        if (!cb || !cb.checked || !this.model) {
          if (overlay) overlay.innerHTML = "";
          return;
        }
        if (!overlay) {
          overlay = document.createElement("div");
          overlay.id = "l2d-hitbox-overlay";
          document.body.appendChild(overlay);
        }
        const internal = this.model.internalModel;
        const core = internal && internal.coreModel;
        if (!core || !core._model) return;
        const ids = core._model.drawables.ids;
        const local = internal.localTransform;
        const world = this.model.transform.worldTransform;
        const dragsList = this.currentStates && Array.isArray(this.currentStates.drags) ? this.currentStates.drags : [];
        const curIdle = (internal.motionManager.groups.idle || "idle").toLowerCase();
        const curIdleNum = curIdle === "idle" ? 0 : parseInt(curIdle.replace("idle", ""), 10) || 0;
        let html = "";
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          if (!id.toLowerCase().startsWith("touch")) continue;
          const b = internal.getDrawableBounds(i);
          if (!b || !Number.isFinite(b.x) || b.width < 4 || b.height < 4) continue;
          const matchingRules = dragsList.filter((d) => d.part && d.part.toLowerCase() === id.toLowerCase());
          if (matchingRules.length > 0) {
            const isAllowedHere = matchingRules.some(
              (r) => !r.reactCondition || !Array.isArray(r.reactCondition.idleOn) || r.reactCondition.idleOn.includes(curIdleNum)
            );
            if (!isAllowedHere) continue;
          }
          const toScreen = (px, py) => {
            const lx = local.a * px + local.c * py + local.tx;
            const ly = local.b * px + local.d * py + local.ty;
            return {
              x: world.a * lx + world.c * ly + world.tx,
              y: world.b * lx + world.d * ly + world.ty
            };
          };
          const p1 = toScreen(b.x, b.y);
          const p2 = toScreen(b.x + b.width, b.y + b.height);
          const left = Math.min(p1.x, p2.x);
          const top = Math.min(p1.y, p2.y);
          const w = Math.abs(p2.x - p1.x);
          const h = Math.abs(p2.y - p1.y);
          if (left + w < 0 || top + h < 0 || left > window.innerWidth || top > window.innerHeight) continue;
          const isDrag = id.toLowerCase().startsWith("touchdrag");
          html += `<div class="hitbox${isDrag ? " hitbox-drag" : ""}" style="left:${Math.round(left)}px;top:${Math.round(top)}px;width:${Math.round(w)}px;height:${Math.round(h)}px">
                        <span>${id}</span>
                    </div>`;
        }
        overlay.innerHTML = html;
      },
      getHitAreasAt(clientX, clientY) {
        if (!this.model) return [];
        const nativeHits = this.model.hitTest(clientX, clientY) || [];
        if (nativeHits.length > 0) return nativeHits;
        const core = this.model.internalModel && this.model.internalModel.coreModel;
        if (!core || !core._model) return [];
        const localPt = this.model.toLocal(new PIXI.Point(clientX, clientY));
        const ids = core._model.drawables.ids;
        const found = [];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          if (!id.toLowerCase().startsWith("touch")) continue;
          const bounds = this.model.internalModel.getDrawableBounds(i);
          if (bounds && bounds.width > 0.01 && bounds.height > 0.01) {
            if (localPt.x >= bounds.x && localPt.x <= bounds.x + bounds.width && localPt.y >= bounds.y && localPt.y <= bounds.y + bounds.height) {
              found.push(id);
            }
          }
        }
        return found;
      },
      findMatchingRule(areaName) {
        const dragsList = this.currentStates && Array.isArray(this.currentStates.drags) ? this.currentStates.drags : [];
        const curIdleStr = (this.model.internalModel.motionManager.groups.idle || "idle").toLowerCase();
        const curIdleNum = curIdleStr === "idle" ? 0 : parseInt(curIdleStr.replace("idle", ""), 10) || 0;
        const candidates = dragsList.filter((d) => d.part && d.part.toLowerCase() === areaName.toLowerCase());
        const exact = candidates.find((d) => d.reactCondition && Array.isArray(d.reactCondition.idleOn) && d.reactCondition.idleOn.includes(curIdleNum));
        if (exact) return exact;
        return candidates.find((d) => !d.reactCondition || !d.reactCondition.idleOn) || candidates[0] || null;
      },
      bindCanvasInteractions() {
        let dragStart = null;
        let hasMoved = false;
        let activeDragPart = null;
        const getCanvasCoords = (clientX, clientY) => {
          if (!this.app || !this.app.view) return { x: clientX, y: clientY };
          const rect = this.app.view.getBoundingClientRect();
          return {
            x: (clientX - rect.left) * (this.app.screen.width / Math.max(rect.width, 1)),
            y: (clientY - rect.top) * (this.app.screen.height / Math.max(rect.height, 1))
          };
        };
        document.addEventListener("mousedown", (e) => {
          if (e.button !== 0) return;
          if (this.transformEditor?.active || e.target.closest("#sidebar, #skinRail, #dockBackBtn, #charModal, #selector, #toggleSidebarBtn, #modelTransformSurface")) return;
          dragStart = { x: e.clientX, y: e.clientY };
          hasMoved = false;
          activeDragPart = null;
          const disableCb = document.getElementById("disableInteractions");
          const modelCb = document.getElementById("modelPositionCheckbox");
          const bgCb = document.getElementById("backgroundPositionCheckbox");
          const canInteract = this.model && (!disableCb || !disableCb.checked) && (!modelCb || !modelCb.checked) && (!bgCb || !bgCb.checked);
          const model = this.model;
          if (canInteract && this.nagamiController) {
            const pt = getCanvasCoords(e.clientX, e.clientY);
            this.nagamiController.setPointerDown(true);
            activeDragPart = this.nagamiController.pressDragPart(pt.x, pt.y);
          }
          const mousemove = (ev) => {
            if (this.transformEditor?.active || this.model !== model) return;
            if (dragStart && Math.hypot(ev.clientX - dragStart.x, ev.clientY - dragStart.y) > 6) {
              hasMoved = true;
            }
            if (canInteract && this.nagamiController) {
              const pt = getCanvasCoords(ev.clientX, ev.clientY);
              this.nagamiController.setPointer(pt.x, pt.y);
              if (activeDragPart) {
                this.nagamiController.moveDragPointer(pt.x, pt.y);
                return;
              }
            }
            if (this.model && modelCb && modelCb.checked) {
              const charKey = this.currentCharFolder || "default";
              const curX = parseFloat(preferences.getItem("modelOffsetX_" + charKey) || 0) + ev.movementX;
              const curY = parseFloat(preferences.getItem("modelOffsetY_" + charKey) || 0) + ev.movementY;
              preferences.setItem("modelOffsetX_" + charKey, curX);
              preferences.setItem("modelOffsetY_" + charKey, curY);
              this.applyModelTransform();
            }
            if (bgCb && bgCb.checked) {
              const style = document.getElementById("backgroundImagePosition").style;
              const x = parseInt(style.left || 0) + ev.movementX;
              const y = parseInt(style.top || 0) + ev.movementY;
              style.left = x + "px";
              style.top = y + "px";
              preferences.setItem("backgroundX", x);
              preferences.setItem("backgroundY", y);
            }
          };
          const mouseup = (ev) => {
            window.removeEventListener("mousemove", mousemove);
            window.removeEventListener("mouseup", mouseup);
            if (canInteract && this.model === model && this.nagamiController) {
              const pt = getCanvasCoords(ev.clientX, ev.clientY);
              this.nagamiController.setPointerDown(false);
              if (activeDragPart && !this.transformEditor?.active) {
                this.nagamiController.releaseDragPointer(pt.x, pt.y);
                activeDragPart = null;
                dragStart = null;
                return;
              }
              if (!hasMoved && !this.transformEditor?.active && !this.nagamiController.ignoreReact) {
                const hitTouch = this.nagamiController.hitTouchPart(pt.x, pt.y);
                if (hitTouch) {
                  const low = hitTouch.toLowerCase();
                  if (low === "touchhead") {
                    this.startAnimation("touch_head");
                  } else if (low === "touchspecial") {
                    this.startAnimation("touch_special");
                  } else if (low === "touchbody") {
                    const bodyMotions = ["touch_body", "main_1", "main_2", "main_3"];
                    this.startAnimation(bodyMotions[Math.floor(Math.random() * bodyMotions.length)]);
                  } else {
                    this.startAnimation(hitTouch);
                  }
                }
              }
            }
            activeDragPart = null;
            dragStart = null;
          };
          window.addEventListener("mousemove", mousemove);
          window.addEventListener("mouseup", mouseup);
        });
        window.addEventListener("mousemove", (event) => {
          if (this.transformEditor?.active) return;
          this.lastPointerPos = { x: event.clientX, y: event.clientY };
          this.focusTarget.x = Math.max(-1, Math.min(1, event.clientX / Math.max(window.innerWidth, 1) * 2 - 1));
          this.focusTarget.y = Math.max(-1, Math.min(1, -(event.clientY / Math.max(window.innerHeight, 1) * 2 - 1)));
          if (this.nagamiController) {
            const pt = getCanvasCoords(event.clientX, event.clientY);
            this.nagamiController.setPointer(pt.x, pt.y);
          }
        });
      }
    });
  }

  // src/viewer/animation.ts
  function installAnimationMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      async loadCharacter(value, selectedSkin) {
        const generation = ++this.viewerGeneration;
        this.transformEditor?.attach();
        this.liveTransformKey = null;
        this.stopSpinePainting();
        this.app?.start?.();
        const loadSession = this.modelLoadSession = { generation };
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        this.currentCharFolder = value;
        this.voiceSession = loadSession;
        const catalogEntry = selectedSkin || this.dockCatalog.find((item) => item.folder === value);
        if (catalogEntry) {
          this.currentViewerShipId = String(catalogEntry.shipId);
          this.currentUnifiedSkinId = String(catalogEntry.skinId);
          this.populateShipSkinSelect(catalogEntry.shipId);
        }
        this.currentStaticSkin = null;
        this.currentStaticShipId = null;
        document.getElementById("quotesGrid").replaceChildren();
        document.getElementById("viewerQuoteStatus").hidden = true;
        document.body.classList.remove("static-viewer-mode");
        document.getElementById("staticViewerPainting").hidden = true;
        document.getElementById("staticViewerNotice").hidden = true;
        document.querySelector(".Canvas").style.visibility = "visible";
        if (window.NagamiBridge && window.NagamiBridge.ready) {
          await window.NagamiBridge.ready;
        }
        if (loadSession !== this.modelLoadSession) return;
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        const voiceSession = this.voiceSession = loadSession;
        this.voiceIndex = {};
        this.localVoiceMode = value === "nabulesi_3";
        this.localVoiceMetadata = null;
        if (this.localVoiceMode) {
          try {
            const voiceResponse = await fetch(`./assets/${value}/voices.json`);
            if (voiceResponse.ok) {
              const metadata = await voiceResponse.json();
              if (metadata?.language === "ja-JP" && Array.isArray(metadata.cues)) {
                this.localVoiceMetadata = metadata;
              }
            }
          } catch (_) {
          }
        } else {
          const context = {
            shipId: String(catalogEntry?.shipId || this.currentViewerShipId || ""),
            skinId: String(catalogEntry?.skinId || this.currentUnifiedSkinId || ""),
            mode: "dynamic"
          };
          const index = await this.loadActionVoiceIndex(value, context);
          if (voiceSession === this.voiceSession) this.voiceIndex = index;
        }
        if (voiceSession !== this.voiceSession) return;
        this.buildLocalVoiceGrid();
        preferences.setItem("selectedCharacter", value);
        this.updateRarityBadge(catalogEntry?.shipId);
        const labelEl = document.querySelector('.selectCharacter input[value="' + value + '"]');
        const openBtn = document.getElementById("openCharModalBtn");
        if (labelEl) {
          labelEl.checked = true;
          const entry = Object.entries(charData).find(([, folder]) => folder === value);
          if (openBtn && entry) openBtn.textContent = entry[0];
        }
        const exts = ["png", "jpg", "jpeg", "webp"];
        const tryLoadBg = (idx) => {
          if (idx >= exts.length) return;
          const fileName = value + "." + exts[idx];
          const img = new Image();
          img.onload = () => {
            if (voiceSession !== this.voiceSession) return;
            selectBG(fileName);
            preferences.setItem("selectedBg", fileName);
          };
          img.onerror = () => tryLoadBg(idx + 1);
          img.src = "./assets/bg/" + fileName;
        };
        tryLoadBg(0);
        this.currentSubtitles = {};
        fetch("./assets/" + value + "/subtitles.json").then((res) => res.ok ? res.json() : {}).then((data) => {
          if (voiceSession === this.voiceSession) this.currentSubtitles = data;
        }).catch(() => {
        });
        this.currentStates = null;
        this.paramOverrides = {};
        try {
          const stRes = await fetch("./assets/" + value + "/states.json");
          if (stRes.ok) {
            const states = await stRes.json();
            if (voiceSession === this.voiceSession) this.currentStates = states;
          }
        } catch (e) {
          if (voiceSession === this.voiceSession) this.currentStates = null;
        }
        if (voiceSession !== this.voiceSession) return;
        if (this._nagamiTicker) {
          this.app.ticker.remove(this._nagamiTicker);
          this._nagamiTicker = null;
        }
        releaseLiveModel(this);
        const modelUrl = "./assets/" + value + "/" + value + ".model3.json";
        try {
          const model = await PIXI.live2d.Live2DModel.from(modelUrl, {
            autoHitTest: false,
            autoFocus: false,
            autoUpdate: false,
            useHighPrecisionMask: true
          });
          if (voiceSession !== this.voiceSession) {
            try {
              model.destroy({ children: true, texture: false, baseTexture: false });
            } catch (_) {
            }
            return;
          }
          model.autoUpdate = false;
          this.model = model;
          const cm = model.internalModel.renderer && model.internalModel.renderer._clippingManager;
          const flags = model.internalModel.coreModel._model.drawables.constantFlags;
          if (cm && Array.isArray(cm._clippingContextListForDraw)) {
            cm._clippingContextListForDraw.forEach((ctx, idx) => {
              if (ctx && (flags[idx] & 8) !== 0) {
                if ("_isInvertedMask" in ctx) ctx._isInvertedMask = true;
                if ("isInvertedMask" in ctx) ctx.isInvertedMask = true;
              }
            });
          }
          const core = model.internalModel.coreModel;
          if (core && !core.getDrawableInvertedMaskBit) {
            core.getDrawableInvertedMaskBit = function(index) {
              return (this._model.drawables.constantFlags[index] & 8) !== 0;
            };
          }
          const defs = model.internalModel.motionManager.definitions || {};
          const idleKey = Object.keys(defs).find((k) => k.toLowerCase() === "idle");
          if (idleKey) {
            model.internalModel.motionManager.groups.idle = idleKey;
          }
          model.internalModel.on("beforeModelUpdate", () => {
            const c = model.internalModel.coreModel;
            if (!c) return;
            const lookCb = document.getElementById("lookAtPointerCheckbox");
            const lookEnabled = !lookCb || lookCb.checked;
            const dt = Math.min(0.05, (this.app.ticker.deltaMS || 16.6) / 1e3);
            const targetX = lookEnabled ? this.focusTarget.x : 0;
            const targetY = lookEnabled ? this.focusTarget.y : 0;
            const dx = smoothDamp(this.focusCurrent.x, targetX, this.focusVelocity.x, 0.15, dt);
            const dy = smoothDamp(this.focusCurrent.y, targetY, this.focusVelocity.y, 0.15, dt);
            this.focusCurrent.x = dx.value;
            this.focusVelocity.x = dx.velocity;
            this.focusCurrent.y = dy.value;
            this.focusVelocity.y = dy.velocity;
            if (lookEnabled || Math.abs(dx.value) > 1e-3 || Math.abs(dy.value) > 1e-3) {
              const paraRange = this.currentStates && this.currentStates.paraRange;
              for (const [paramId, val] of applyParaRangeFocus(dx.value, dy.value, paraRange)) {
                c.setParameterValueById(paramId, val);
              }
            }
            if (!this.paramOverrides) return;
            for (let paramId in this.paramOverrides) {
              if (paramId && paramId !== "empty") {
                c.setParameterValueById(paramId, this.paramOverrides[paramId]);
              }
            }
          });
          this.app.stage.addChild(model);
          this.attachLiveTransform(catalogEntry?.shipId, catalogEntry?.skinId);
          this.populateAnimationsList(model);
          this.buildQuotesGrid();
          if (window.NagamiCore && window.NagamiCore.Controller) {
            if (this._nagamiTicker) {
              this.app.ticker.remove(this._nagamiTicker);
              this._nagamiTicker = null;
            }
            const animatorData = await window.NagamiCore.parseAnimator(fetch, modelUrl);
            if (voiceSession !== this.voiceSession) return;
            const touchParts = (this.currentStates?.drags || []).map((d) => d.part).filter(Boolean);
            const allTouch = Array.from(/* @__PURE__ */ new Set(["TouchSpecial", "TouchHead", "TouchBody", ...touchParts]));
            this.nagamiController = new window.NagamiCore.Controller({
              model,
              live2d: PIXI.live2d,
              config: {
                defaultScale: 50,
                designHeight: 1080,
                dragRateMultipliers: { x: 0.2, y: 0.2, damping: 0.3 }
              },
              assistant: {
                idleAction: "idle",
                touchParts: allTouch
              },
              entry: this.currentStates || {},
              interactions: !document.getElementById("disableInteractions")?.checked,
              censored: false,
              animator: animatorData,
              onActionChange: (action) => {
                if (voiceSession !== this.voiceSession) return;
                const name = typeof action === "string" ? action.toLowerCase() : "";
                this.lastPlayedMotion = name;
                this.controllerActionChangeVersion += 1;
                this.playActionVoice(name);
              },
              onIdleChange: () => {
              }
            });
            trackMotions(this.nagamiController);
            this.nagamiController.setFocusEnabled(!this.transformEditor?.active && !!document.getElementById("lookAtPointerCheckbox")?.checked);
            this.nagamiController.beginWarmup();
            this.nagamiController.endWarmup();
            await this.nagamiController.trigger("idle", { force: true });
            if (voiceSession !== this.voiceSession) return;
            setTimeout(() => {
              if (voiceSession === this.voiceSession) this.startAnimation("login");
            }, 250);
            this._nagamiTicker = () => {
              if (!this.nagamiController) return;
              this.nagamiController.update(this.app.ticker.deltaMS, window.innerHeight);
              const lookCb = document.getElementById("lookAtPointerCheckbox");
              const lookEnabled = !lookCb || lookCb.checked;
              const core2 = model.internalModel && model.internalModel.coreModel;
              if (lookEnabled && core2) {
                const paraRange = this.currentStates && this.currentStates.paraRange;
                for (const [paramId, val] of applyParaRangeFocus(this.focusCurrent.x, this.focusCurrent.y, paraRange)) {
                  core2.setParameterValueById(paramId, val);
                }
                core2.update();
              }
              this.updateHitboxOverlay();
            };
            this.app.ticker.add(this._nagamiTicker);
          }
        } catch (err) {
          if (loadSession !== this.modelLoadSession) return;
          console.error("Fehler beim Laden des Live2D-Modells:", err);
          if (selectedSkin?.mode === "dualform") throw err;
        }
      },
      async loadActionVoiceIndex(folder, context) {
        const resourcePath = `assets/${folder}/voice-index.json`;
        try {
          const response = await fetch("./" + resourcePath, { cache: "no-store" });
          if (!response.ok) {
            this.recordResourceRuntimeError?.({ action: "voice-index", resourcePath, stage: "metadata-load", errorCode: `http-${response.status}` }, context);
            return {};
          }
          const index = await response.json();
          if (!index || typeof index !== "object" || Array.isArray(index)) {
            this.recordResourceRuntimeError?.({ action: "voice-index", resourcePath, stage: "metadata-parse", errorCode: "invalid-index" }, context);
            return {};
          }
          return index;
        } catch (error) {
          this.recordResourceRuntimeError?.({ action: "voice-index", resourcePath, stage: "metadata-load", errorCode: error?.name || "request-failed" }, context);
          return {};
        }
      },
      populateAnimationsList(model) {
        if (!this.selectAnimation) return;
        this.selectAnimation.innerHTML = "";
        const definitions = model.internalModel.motionManager.definitions || {};
        const rawGroups = Object.keys(definitions).filter((g) => g.toLowerCase() !== "effect");
        const idleList = [];
        const mainLines = [];
        const touchList = [];
        const eventList = [];
        const dragList = [];
        const EVENT_LABELS = {
          mission: "Mission",
          mission_complete: "Mission Complete",
          complete: "Expedition Complete",
          expedition: "Expedition Complete",
          login: "Login",
          home: "Return to Port",
          mail: "Mail",
          wedding: "Pledge",
          get: "Receive",
          unlock: "Receive",
          detail: "View Details",
          mvp: "Victory",
          lose: "Defeat",
          upgrade: "Enhancing Complete",
          battle: "Flagship Fight",
          skill: "Skills",
          hp_warning: "Low HP",
          gift: "Present"
        };
        const TOUCH_LABELS = {
          touch_body: "Touch",
          touch_head: "Head Pat",
          touch_special: "Special Touch"
        };
        const naturalSort = (a, b) => a.group.localeCompare(b.group, void 0, { numeric: true, sensitivity: "base" });
        rawGroups.forEach((group) => {
          const low = group.toLowerCase();
          if (low.endsWith("_ex")) return;
          if (/^idle\d*$/.test(low)) {
            const num = low.replace("idle", "");
            const label = num === "" ? "Default" : `Idle Pose ${num}`;
            idleList.push({ group, label });
          } else if (/^main_\d+$/.test(low)) {
            const num = low.replace("main_", "");
            mainLines.push({ group, label: `Main Line ${num}` });
          } else if (TOUCH_LABELS[low]) {
            touchList.push({ group, label: TOUCH_LABELS[low] });
          } else if (low.startsWith("touch_drag")) {
            const num = low.replace("touch_drag", "");
            dragList.push({ group, label: `Drag ${num || "0"}` });
          } else if (low.startsWith("touch_idle")) {
            const num = low.replace("touch_idle", "");
            dragList.push({ group, label: `Drag Idle ${num === "" ? "0" : num}` });
          } else if (low.startsWith("touch_")) {
            const clean = group.replace(/^touch_/i, "").replace(/_/g, " ");
            touchList.push({ group, label: clean.charAt(0).toUpperCase() + clean.slice(1) });
          } else {
            const label = EVENT_LABELS[low] || group.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
            eventList.push({ group, label });
          }
        });
        idleList.sort(naturalSort);
        mainLines.sort(naturalSort);
        dragList.sort(naturalSort);
        if (idleList.length > 0) {
          const sec = document.createElement("div");
          sec.className = "anim-section";
          sec.innerHTML = `<div class="anim-sec-title">Idle Pose</div>`;
          const pillBox = document.createElement("div");
          pillBox.className = "idle-pill-box";
          const curIdle = (model.internalModel.motionManager.groups.idle || "idle").toLowerCase();
          idleList.forEach((item) => {
            const btn = document.createElement("button");
            btn.className = "idle-pill";
            btn.dataset.idleGroup = item.group.toLowerCase();
            if (item.group.toLowerCase() === curIdle) btn.classList.add("active");
            btn.textContent = item.label;
            btn.addEventListener("click", () => {
              pillBox.querySelectorAll(".idle-pill").forEach((p) => p.classList.remove("active"));
              btn.classList.add("active");
              this.startAnimation(item.group);
            });
            pillBox.appendChild(btn);
          });
          sec.appendChild(pillBox);
          this.selectAnimation.appendChild(sec);
        }
        const renderGridSection = (title, items) => {
          if (!items.length) return;
          const sec = document.createElement("div");
          sec.className = "anim-section";
          sec.innerHTML = `<div class="anim-sec-title">${title}</div>`;
          const grid = document.createElement("div");
          grid.className = "anim-grid-2";
          items.forEach((item) => {
            const btn = document.createElement("button");
            btn.className = "anim-btn";
            btn.textContent = item.label;
            btn.addEventListener("click", () => {
              this.selectAnimation.querySelectorAll(".anim-btn").forEach((b) => b.classList.remove("active-motion"));
              btn.classList.add("active-motion");
              this.startAnimation(item.group);
            });
            grid.appendChild(btn);
          });
          sec.appendChild(grid);
          this.selectAnimation.appendChild(sec);
        };
        renderGridSection("Main Lines", mainLines);
        renderGridSection("Touch", touchList);
        renderGridSection("Events", eventList);
        renderGridSection("Drag Poses", dragList);
      },
      applyStateRule(rule) {
        if (!this.model || !rule) return;
        const mm = this.model.internalModel.motionManager;
        const allGroups = Object.keys(mm.definitions || {});
        if (typeof rule.idle === "number") {
          const targetName = rule.idle === 0 ? "idle" : "idle" + rule.idle;
          const matched = allGroups.find((g) => g.toLowerCase() === targetName);
          if (matched) {
            mm.groups.idle = matched;
          }
        }
        if (rule.trigger && rule.trigger.action) {
          this.startAnimation(rule.trigger.action);
        }
      },
      async startAnimation(motionGroup) {
        if (!this.model) return;
        const oathCb = document.getElementById("oathModeCheckbox");
        const isOath = oathCb && oathCb.checked;
        const mm = this.model.internalModel.motionManager;
        const definitions = mm.definitions || {};
        const allGroups = Object.keys(definitions);
        let targetGroupName = motionGroup;
        if (isOath) {
          const exCandidate = allGroups.find((g) => g.toLowerCase() === (motionGroup + "_ex").toLowerCase());
          if (exCandidate) {
            targetGroupName = exCandidate;
          }
        }
        const exactGroup = allGroups.find((g) => g.toLowerCase() === targetGroupName.toLowerCase()) || targetGroupName;
        const lowGroup = exactGroup.toLowerCase();
        this.lastPlayedMotion = lowGroup;
        const voiceSession = this.voiceSession;
        const actionChangeVersion = this.controllerActionChangeVersion;
        if (this.nagamiController) {
          if (/^idle\d*$/.test(lowGroup)) {
            document.querySelectorAll(".idle-pill").forEach((p) => {
              p.classList.toggle("active", p.dataset.idleGroup === lowGroup);
            });
            await this.nagamiController.setIdleVariant(exactGroup);
          } else {
            const poseIdx = this.nagamiController.poseForAction(exactGroup);
            if (poseIdx !== null) {
              this.nagamiController.changeIdleIndex(poseIdx === 0 ? "idle" : `idle${poseIdx}`);
            }
            await this.nagamiController.trigger(exactGroup, { force: true });
          }
        } else {
          if (lowGroup.startsWith("idle")) {
            mm.groups.idle = exactGroup;
          }
          this.model.motion(exactGroup, 0, 3);
        }
        if (voiceSession !== this.voiceSession) return;
        if (this.controllerActionChangeVersion === actionChangeVersion) {
          const activeCard = document.querySelector(`.quote-card[data-motion="${motionGroup.toLowerCase()}"]`);
          this.playActionVoice(lowGroup, activeCard);
        }
        let text = null;
        if (this.currentSubtitles) {
          if (isOath && this.currentSubtitles[motionGroup + "_ex"]) {
            text = this.currentSubtitles[motionGroup + "_ex"];
          } else {
            text = this.currentSubtitles[motionGroup] || (motionGroup === "get" ? this.currentSubtitles["unlock"] : null);
          }
        }
        this.renderSubtitle(text);
      },
      renderSubtitle(text) {
        this.subtitleText = text || "";
        if (this.subtitleTimeout) clearTimeout(this.subtitleTimeout);
        const enabled = document.getElementById("showSubtitlesCheckbox")?.checked !== false;
        const visible = enabled && !!text;
        let subBox = document.getElementById("l2d-subtitle");
        if (!subBox && !visible) return;
        if (!subBox) {
          subBox = document.createElement("div");
          subBox.id = "l2d-subtitle";
          subBox.innerHTML = `<span class="sub-text"></span><div class="sub-wave">${"<span></span>".repeat(18)}</div>`;
          document.body.appendChild(subBox);
        }
        const textEl = subBox.querySelector(".sub-text");
        if (textEl) textEl.textContent = visible ? text : "";
        subBox.style.opacity = visible ? "1" : "0";
        if (text && !this.currentAudio) this.subtitleTimeout = setTimeout(() => this.renderSubtitle(""), 5500);
      }
    });
  }

  // src/viewer/resource-diagnostics.ts
  function safeResourcePath(value) {
    const path = String(value || "").replaceAll("\\", "/");
    const match = path.match(/(?:^|\/)(assets\/[^?#]+)/i);
    return match ? match[1] : "";
  }
  var RuntimeResourceDiagnostics = class {
    constructor() {
      __publicField(this, "entries", []);
      __publicField(this, "keys", /* @__PURE__ */ new Set());
    }
    record(context, event) {
      const entry = {
        shipId: String(context.shipId || ""),
        skinId: String(context.skinId || ""),
        mode: String(context.mode || ""),
        action: String(event.action || "load"),
        resourcePath: safeResourcePath(event.resourcePath),
        stage: String(event.stage || "load"),
        errorCode: event.errorCode == null ? "unknown" : String(event.errorCode),
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
      const key = JSON.stringify([entry.shipId, entry.skinId, entry.action, entry.resourcePath, entry.stage, entry.errorCode]);
      if (this.keys.has(key)) return;
      this.keys.add(key);
      this.entries.push(entry);
      if (this.entries.length > 100) {
        const removed = this.entries.shift();
        this.keys.delete(JSON.stringify([removed.shipId, removed.skinId, removed.action, removed.resourcePath, removed.stage, removed.errorCode]));
      }
    }
    export() {
      return [...this.entries];
    }
  };

  // src/viewer/transform-editor.ts
  var fields = ["x", "y", "scale"];
  var round = (value) => Number(value.toFixed(5));
  var TransformEditor = class {
    constructor(onEditing) {
      __publicField(this, "onEditing", onEditing);
      __publicField(this, "scene");
      __publicField(this, "draft");
      __publicField(this, "pointer");
      __publicField(this, "open", document.querySelector("#adjustModel"));
      __publicField(this, "panel", document.querySelector("#modelTransformEditor"));
      __publicField(this, "surface", document.querySelector("#modelTransformSurface"));
      __publicField(this, "legacySettings", document.querySelector("#viewerModelSettings"));
      __publicField(this, "inputs", {
        x: this.panel.querySelector("#modelTransformX"),
        y: this.panel.querySelector("#modelTransformY"),
        scale: this.panel.querySelector("#modelTransformScale")
      });
      __publicField(this, "save", this.panel.querySelector("#modelTransformSave"));
      this.open.onclick = () => {
        if (!this.scene) return;
        this.draft = { ...this.value };
        this.updateVisibility();
        this.onEditing(true);
        this.syncInputs();
        this.inputs.x.focus();
      };
      this.save.onclick = () => {
        if (!this.scene || !this.draft || this.save.disabled) return;
        const { x, y, scale } = this.draft;
        if (x === 0 && y === 0 && scale === 1) preferences.removeItem(this.scene.key);
        else preferences.setItem(this.scene.key, JSON.stringify({ version: 1, x, y, scale }));
        this.finish(true);
      };
      this.panel.querySelector("#modelTransformCancel").onclick = () => this.finish(true);
      this.panel.querySelector("#modelTransformReset").onclick = () => {
        Object.assign(this.draft, DEFAULT_TRANSFORM);
        this.preview();
      };
      this.panel.querySelector("#modelTransformCenter").onclick = () => {
        const { x, y } = this.scene?.center?.() ?? DEFAULT_TRANSFORM;
        this.update("x", x);
        this.update("y", y);
        this.preview();
      };
      for (const field of fields) {
        const input = this.inputs[field];
        input.oninput = () => {
          if (!this.draft) return;
          if (input.validity.valid && Number.isFinite(input.valueAsNumber)) {
            this.update(field, input.valueAsNumber / 100);
            this.scene?.render();
          }
          this.save.disabled = fields.some((name) => !this.inputs[name].validity.valid);
        };
      }
      this.surface.onpointerdown = (event) => {
        if (event.button !== 0 || this.pointer) return;
        event.preventDefault();
        this.surface.setPointerCapture(event.pointerId);
        this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      };
      this.surface.onpointermove = (event) => {
        if (!this.draft || this.pointer?.id !== event.pointerId) return;
        const { width, height } = this.surface.getBoundingClientRect();
        this.update("x", this.draft.x + (event.clientX - this.pointer.x) / Math.max(1, width));
        this.update("y", this.draft.y + (event.clientY - this.pointer.y) / Math.max(1, height));
        this.pointer.x = event.clientX;
        this.pointer.y = event.clientY;
        this.preview();
      };
      this.surface.onlostpointercapture = (event) => {
        if (this.pointer?.id === event.pointerId) this.pointer = void 0;
      };
      this.surface.addEventListener("wheel", (event) => {
        if (!this.draft) return;
        event.preventDefault();
        const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
        const delta = Math.max(-300, Math.min(300, event.deltaY * units));
        this.update("scale", this.draft.scale * Math.exp(-delta / 500));
        this.preview();
      }, { passive: false });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && this.active) {
          event.preventDefault();
          this.finish(true);
        }
      });
    }
    get active() {
      return this.draft !== void 0;
    }
    get value() {
      return this.draft ?? (this.scene ? parseSkinTransform(preferences.getItem(this.scene.key)) : DEFAULT_TRANSFORM);
    }
    valueFor(key) {
      return key && key === this.scene?.key ? this.value : DEFAULT_TRANSFORM;
    }
    attach(scene) {
      this.finish();
      this.scene = scene;
      this.updateVisibility();
      scene?.render();
    }
    update(field, value) {
      if (!this.draft || !Number.isFinite(value)) return;
      const [min, max] = TRANSFORM_LIMITS[field];
      this.draft[field] = Math.min(max, Math.max(min, value));
    }
    preview() {
      this.syncInputs();
      this.scene?.render();
    }
    syncInputs() {
      if (!this.draft) return;
      for (const field of fields) this.inputs[field].value = String(round(this.draft[field] * 100));
      this.save.disabled = false;
    }
    finish(focus = false) {
      if (!this.draft) return;
      this.draft = void 0;
      if (this.pointer && this.surface.hasPointerCapture(this.pointer.id)) this.surface.releasePointerCapture(this.pointer.id);
      this.pointer = void 0;
      this.scene?.render();
      this.updateVisibility();
      this.onEditing(false);
      if (focus) this.open.focus();
    }
    updateVisibility() {
      this.open.hidden = !this.scene || this.active;
      this.panel.hidden = this.surface.hidden = !this.active;
      this.legacySettings.inert = this.active;
    }
  };

  // src/viewer/viewer.ts
  var Viewer = class {
    constructor() {
      this.canvas = document.querySelector(".Canvas");
      this.selectCharacter = document.querySelector(".selectCharacter");
      this.selectAnimation = document.querySelector(".selectAnimation");
      this.currentSubtitles = {};
      this.currentCharFolder = "";
      this.dockCatalog = [];
      this.resourceRuntimeDiagnostics = new RuntimeResourceDiagnostics();
      this.dockNames = {};
      this.dockDecorations = null;
      this.fullDockDecorations = {};
      this.dockShipMeta = {};
      this.localVoiceMode = false;
      this.localVoiceMetadata = null;
      this.controllerActionChangeVersion = 0;
      this.voiceIndex = {};
      this.currentAudio = null;
      this.model = null;
      this.spinePainting = null;
      this.spinePaintingEnabled = false;
      this.viewerGeneration = 0;
      this.modeIntentRevision = 0;
      this.qaModeEnabled = preferences.getItem("qaModeEnabled") === "true";
      this.qaShipIndex = 0;
      this.voiceVolume = parseFloat(preferences.getItem("voiceVolume") ?? 0.7);
      this.focusTarget = { x: 0, y: 0 };
      this.focusCurrent = { x: 0, y: 0 };
      this.focusVelocity = { x: 0, y: 0 };
      this.transformEditor = new TransformEditor((active) => {
        if (active) {
          this.focusTarget = { x: 0, y: 0 };
          this.nagamiController?.setPointerDown(false);
          this.nagamiController?.cancelDragPointer();
        }
        this.nagamiController?.setFocusEnabled(!active && !!document.getElementById("lookAtPointerCheckbox")?.checked);
      });
      this.initUI();
      this.buildCharacterList();
      this.buildDockCatalog();
      this.buildQuotesGrid();
      this.app = new PIXI.Application({
        backgroundColor: 1119516,
        backgroundAlpha: 0,
        resizeTo: window,
        antialias: true,
        stencil: true,
        premultipliedAlpha: false
      });
      this.app.stop();
      this.canvas.innerHTML = "";
      this.canvas.appendChild(this.app.view);
      window.app = this.app;
      window.onresize = () => {
        this.app.renderer.resize(window.innerWidth, window.innerHeight);
        this.applyModelTransform();
      };
      this.bindCanvasInteractions();
      const dockBack = document.getElementById("dockBackBtn");
      if (dockBack) dockBack.addEventListener("click", () => this.showDock());
      if (typeof charData !== "undefined") {
        const charValues = Object.values(charData);
        const savedChar = preferences.getItem("selectedCharacter");
      }
    }
    saveDockState() {
      this.dockState?.saveScroll();
    }
    resourceRuntimeContext() {
      return this.currentStaticSkin ? { shipId: String(this.currentStaticShipId || ""), skinId: String(this.currentStaticSkin.skinId || ""), mode: "static" } : { shipId: String(this.currentViewerShipId || ""), skinId: String(this.currentUnifiedSkinId || ""), mode: this.localVoiceMode ? "local-voice" : "dynamic" };
    }
    recordResourceRuntimeError(event, context = this.resourceRuntimeContext()) {
      this.resourceRuntimeDiagnostics || (this.resourceRuntimeDiagnostics = new RuntimeResourceDiagnostics());
      this.resourceRuntimeDiagnostics.record(context, event);
    }
    exportResourceDiagnostics() {
      const payload = { schemaVersion: 1, exportedAt: (/* @__PURE__ */ new Date()).toISOString(), source: "viewer-runtime", resourceRuntimeErrors: this.resourceRuntimeDiagnostics.export() };
      const link = document.createElement("a");
      link.href = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(payload, null, 2))}`;
      link.download = "viewer-resource-diagnostics.json";
      link.click();
    }
    transformKey(shipId2, skinId2, representation) {
      return this.domainRepository && shipId2 && skinId2 ? skinTransformKey(this.domainRepository, { shipId: String(shipId2), skinId: String(skinId2) }, representation) : null;
    }
    attachStaticTransform(shipId2, skinId2) {
      if (!this.transformEditor) return;
      const painting = document.getElementById("staticViewerPainting");
      const key = !painting.hidden && painting.hasAttribute("src") && this.transformKey(shipId2, skinId2, "static");
      painting.style.transform = "";
      this.transformEditor.attach(key ? { key, render: () => {
        const { x, y, scale } = this.transformEditor.value;
        painting.style.transform = x || y || scale !== 1 ? `translate(${x * 100}vw, ${y * 100}vh) scale(${1.08 * scale})` : "";
      } } : void 0);
    }
    attachLiveTransform(shipId2, skinId2) {
      const key = this.transformKey(shipId2, skinId2, "live2d");
      this.liveTransformKey = key;
      this.transformEditor?.attach(key ? {
        key,
        render: () => this.applyModelTransform(),
        center: () => {
          const base = this.baseModelTransform();
          return { x: 0.5 - base.x / window.innerWidth, y: 0.5 - base.y / window.innerHeight };
        }
      } : void 0);
      if (!key || !this.transformEditor) this.applyModelTransform();
    }
    baseModelTransform() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const charKey = this.currentCharFolder || "default";
      const designHeight = 1080;
      const screenRatio = height / designHeight;
      const core = this.model.internalModel && this.model.internalModel.coreModel;
      const ppu = this.model.internalModel && this.model.internalModel.pixelsPerUnit || core && core._model && core._model.canvasinfo && core._model.canvasinfo.PixelsPerUnit || 100;
      const entry = this.currentStates || {};
      const rawOffset = Array.isArray(entry.offset) ? entry.offset : [0, 0];
      const rawScale = typeof entry.scale === "number" && entry.scale > 0 ? entry.scale : 50;
      const newMainOffset = Array.isArray(entry.newMainOffset) ? entry.newMainOffset : [0, -10];
      const newMainScale = typeof entry.newMainScale === "number" ? entry.newMainScale : 1;
      const l = newMainScale * 1.5;
      const officialScale = rawScale * l / Math.max(ppu, 1) * screenRatio;
      const hX = newMainOffset[0] + l * (Number(rawOffset[0]) || 0);
      const hY = newMainOffset[1] + l * (Number(rawOffset[1]) || 0);
      const officialPosX = width / 2 + hX * screenRatio;
      const officialPosY = height / 2 - hY * screenRatio;
      const savedPct = parseFloat(preferences.getItem("modelSizePct_" + charKey));
      const pct = Number.isFinite(savedPct) && savedPct > 0 ? savedPct : 100;
      const finalScale = officialScale * (pct / 100);
      const manualOffsetX = parseFloat(preferences.getItem("modelOffsetX_" + charKey));
      const manualOffsetY = parseFloat(preferences.getItem("modelOffsetY_" + charKey));
      return {
        x: officialPosX + (Number.isFinite(manualOffsetX) ? manualOffsetX : 0),
        y: officialPosY + (Number.isFinite(manualOffsetY) ? manualOffsetY : 0),
        scale: finalScale,
        pct
      };
    }
    applyModelTransform() {
      if (!this.model) return;
      const base = this.baseModelTransform();
      const adjustment = this.transformEditor?.valueFor(this.liveTransformKey) ?? DEFAULT_TRANSFORM;
      const { x, y, scale } = composeSkinTransform(base, adjustment, window.innerWidth, window.innerHeight);
      const sizeSlider = document.getElementById("modelSizeSlider");
      const sizeVal = document.getElementById("modelSizeVal");
      if (sizeSlider) sizeSlider.value = Math.round(base.pct);
      if (sizeVal) sizeVal.textContent = Math.round(base.pct);
      this.model.anchor.set(0.5, 0.5);
      this.model.scale.set(scale, scale);
      this.model.position.set(x, y);
    }
    resetView() {
      const charKey = this.currentCharFolder || "default";
      preferences.removeItem("modelSizePct_" + charKey);
      preferences.removeItem("modelOffsetX_" + charKey);
      preferences.removeItem("modelOffsetY_" + charKey);
      this.applyModelTransform();
    }
    async resetPose() {
      if (!this.model) return;
      this.paramOverrides = {};
      this.stopCurrentAudio();
      this.clearQuotePlayback();
      const subBox = document.getElementById("l2d-subtitle");
      if (subBox) subBox.style.opacity = "0";
      if (this.nagamiController) {
        await this.nagamiController.resetInteractions();
        return;
      }
      const defs = this.model.internalModel.motionManager.definitions || {};
      const baseIdle = Object.keys(defs).find((k) => k.toLowerCase() === "idle") || "idle";
      this.model.internalModel.motionManager.groups.idle = baseIdle;
      this.startAnimation(baseIdle);
    }
    initUI() {
      const spineAnimationCheckbox = document.getElementById("spineAnimationCheckbox");
      if (spineAnimationCheckbox) {
        spineAnimationCheckbox.addEventListener("change", () => {
          this.setSpineAnimationEnabled(spineAnimationCheckbox.checked);
        });
      }
      document.getElementById("dualFormModeSelect")?.addEventListener("change", (event) => {
        this.selectDualFormMode(event.target.value);
      });
      const qaCheckbox = document.getElementById("qaModeCheckbox");
      if (qaCheckbox) {
        qaCheckbox.checked = this.qaModeEnabled;
        qaCheckbox.addEventListener("change", () => this.setQaMode(qaCheckbox.checked));
      }
      document.getElementById("qaPreviousButton")?.addEventListener("click", () => this.qaNavigate(-1));
      document.getElementById("qaNextButton")?.addEventListener("click", () => this.qaNavigate(1));
      document.getElementById("qaReportButton")?.addEventListener("click", () => this.toggleQaReportForm(true));
      document.getElementById("qaCancelReportButton")?.addEventListener("click", () => this.toggleQaReportForm(false));
      document.getElementById("qaSaveReportButton")?.addEventListener("click", () => this.saveQaReport());
      document.getElementById("qaExportReportsButton")?.addEventListener("click", () => this.exportQaReports());
      document.getElementById("exportResourceDiagnosticsButton")?.addEventListener("click", () => this.exportResourceDiagnostics());
      document.getElementById("qaCopyShipId")?.addEventListener("click", () => this.copyQaValue("shipId"));
      document.getElementById("qaCopySkinId")?.addEventListener("click", () => this.copyQaValue("skinId"));
      document.getElementById("qaCopyReference")?.addEventListener("click", () => this.copyQaValue("reference"));
      document.addEventListener("keydown", (event) => this.handleQaKeydown(event));
      this.updateQaControls();
      const lookCb = document.getElementById("lookAtPointerCheckbox");
      if (lookCb) {
        lookCb.addEventListener("change", () => {
          if (!lookCb.checked) {
            this.focusTarget = { x: 0, y: 0 };
          }
          if (this.nagamiController) {
            this.nagamiController.setFocusEnabled(lookCb.checked && !this.transformEditor.active);
          }
        });
      }
      this.initSkinRail();
      const toggleBtn = document.getElementById("toggleSidebarBtn");
      const sidebar = document.getElementById("sidebar");
      if (toggleBtn && sidebar && !this.sidebarToggleInitialized) {
        this.sidebarToggleInitialized = true;
        toggleBtn.addEventListener("click", () => {
          sidebar.classList.toggle("collapsed");
        });
      }
      document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
          document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
          btn.classList.add("active");
          const targetPane = document.getElementById(btn.dataset.tab);
          if (targetPane) targetPane.classList.add("active");
        });
      });
      const charModal = document.getElementById("charModal");
      const openBtn = document.getElementById("openCharModalBtn");
      const closeBtn = document.getElementById("closeCharModalBtn");
      const searchInput = document.getElementById("charSearchInput");
      if (openBtn && charModal) {
        openBtn.addEventListener("click", () => {
          this.filterCharacterListForCurrentShip();
          charModal.classList.add("open");
          if (searchInput) {
            searchInput.value = "";
            searchInput.dispatchEvent(new Event("input"));
          }
        });
      }
      if (closeBtn && charModal) {
        closeBtn.addEventListener("click", () => charModal.classList.remove("open"));
      }
      if (charModal) {
        charModal.addEventListener("click", (e) => {
          if (e.target === charModal) charModal.classList.remove("open");
        });
      }
      const alphaBar = document.getElementById("alphaFilterBar");
      if (alphaBar) {
        const letters = ["ALL", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "#"];
        alphaBar.innerHTML = "";
        letters.forEach((char) => {
          const btn = document.createElement("button");
          btn.textContent = char;
          btn.setAttribute("aria-pressed", String(char === "ALL"));
          btn.addEventListener("click", () => {
            Array.from(alphaBar.children).forEach((b) => {
              b.setAttribute("aria-pressed", String(b === btn));
            });
            document.querySelectorAll(".selectCharacter .skin-card-wrap").forEach((cardWrap) => {
              const firstChar = (cardWrap.dataset.ship || "").trim().charAt(0).toUpperCase();
              if (char === "ALL") {
                cardWrap.style.display = "flex";
              } else if (char === "#") {
                cardWrap.style.display = !/[A-Z]/.test(firstChar) ? "flex" : "none";
              } else {
                cardWrap.style.display = firstChar === char ? "flex" : "none";
              }
            });
          });
          alphaBar.appendChild(btn);
        });
      }
      const volSlider = document.getElementById("voiceVolumeSlider");
      const volVal = document.getElementById("voiceVolumeVal");
      if (volSlider && volVal) {
        const initVol = Math.round(this.voiceVolume * 100);
        volSlider.value = initVol;
        volVal.textContent = initVol;
        volSlider.addEventListener("input", (e) => {
          const val = e.target.value;
          volVal.textContent = val;
          this.voiceVolume = val / 100;
          preferences.setItem("voiceVolume", this.voiceVolume);
          if (this.currentAudio) this.currentAudio.volume = this.voiceVolume;
        });
      }
      const sizeSlider = document.getElementById("modelSizeSlider");
      const sizeVal = document.getElementById("modelSizeVal");
      if (sizeSlider && sizeVal) {
        sizeSlider.addEventListener("input", (e) => {
          const pct = Math.max(20, parseFloat(e.target.value));
          sizeVal.textContent = Math.round(pct);
          const charKey = this.currentCharFolder || "default";
          preferences.setItem("modelSizePct_" + charKey, pct);
          this.applyModelTransform();
        });
      }
      const bgImg = document.getElementById("backgroundImage");
      const bgSlider = document.getElementById("backgroundSizeSlider");
      const bgVal = document.getElementById("bgSizeVal");
      const initBgSize = parseFloat(preferences.getItem("backgroundSize") ?? 100);
      if (bgImg) {
        bgImg.style.width = initBgSize + "%";
        bgImg.style.height = initBgSize + "%";
      }
      if (bgSlider && bgVal) {
        bgSlider.value = initBgSize;
        bgVal.textContent = initBgSize;
        bgSlider.addEventListener("input", (e) => {
          const val = e.target.value;
          bgVal.textContent = val;
          if (bgImg) {
            bgImg.style.width = val + "%";
            bgImg.style.height = val + "%";
          }
          preferences.setItem("backgroundSize", val);
        });
      }
      const bgPos = document.getElementById("backgroundImagePosition");
      if (bgPos) {
        bgPos.style.left = parseFloat(preferences.getItem("backgroundX") || 0) + "px";
        bgPos.style.top = parseFloat(preferences.getItem("backgroundY") || 0) + "px";
      }
      setInterval(() => {
        const chatterCb = document.getElementById("idleChatterCheckbox");
        if (chatterCb && chatterCb.checked && this.model && !this.transformEditor.active) {
          const chatterPool = ["main_1", "main_2", "main_3", "touch_body", "touch_head"];
          const pick = chatterPool[Math.floor(Math.random() * chatterPool.length)];
          this.startAnimation(pick);
        }
      }, 15e3);
      document.querySelectorAll('.slider-row input[type="range"]').forEach((slider) => {
        const updateFromMouse = (clientX) => {
          const rect = slider.getBoundingClientRect();
          const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
          const min = parseFloat(slider.min || 0);
          const max = parseFloat(slider.max || 100);
          const step = parseFloat(slider.step || 1);
          let val = min + ratio * (max - min);
          val = Math.round(val / step) * step;
          slider.value = val;
          slider.dispatchEvent(new Event("input", { bubbles: true }));
        };
        slider.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          updateFromMouse(e.clientX);
          const onMove = (ev) => updateFromMouse(ev.clientX);
          const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
          };
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        });
      });
      const charList = document.querySelector(".selectCharacter");
      const scrollTrack = document.getElementById("customCharScrollTrack");
      const scrollThumb = document.getElementById("customCharScrollThumb");
      if (charList && scrollTrack && scrollThumb) {
        const syncThumb = () => {
          const maxScroll = charList.scrollHeight - charList.clientHeight;
          if (maxScroll <= 0) {
            scrollThumb.style.display = "none";
            return;
          }
          scrollThumb.style.display = "block";
          const ratio = charList.scrollTop / maxScroll;
          const maxTop = scrollTrack.clientHeight - scrollThumb.clientHeight;
          scrollThumb.style.top = ratio * maxTop + "px";
        };
        charList.addEventListener("scroll", syncThumb);
        if (openBtn) openBtn.addEventListener("click", () => setTimeout(syncThumb, 50));
        if (alphaBar) alphaBar.addEventListener("click", () => setTimeout(syncThumb, 50));
        const moveToClientY = (clientY) => {
          const rect = scrollTrack.getBoundingClientRect();
          const thumbH = scrollThumb.clientHeight;
          const maxTop = rect.height - thumbH;
          if (maxTop <= 0) return;
          const pos = Math.min(maxTop, Math.max(0, clientY - rect.top - thumbH / 2));
          const ratio = pos / maxTop;
          const maxScroll = charList.scrollHeight - charList.clientHeight;
          charList.scrollTop = ratio * maxScroll;
        };
        scrollTrack.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          moveToClientY(e.clientY);
          const onMove = (ev) => moveToClientY(ev.clientY);
          const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
          };
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        });
      }
      const resetViewBtn = document.getElementById("resetViewBtn");
      if (resetViewBtn) {
        resetViewBtn.addEventListener("click", () => this.resetView());
      }
      const resetPoseBtn = document.getElementById("resetPoseBtn");
      if (resetPoseBtn) {
        resetPoseBtn.addEventListener("click", () => this.resetPose());
      }
      const hitboxCb = document.getElementById("showHitboxesCheckbox");
      if (hitboxCb) {
        hitboxCb.addEventListener("change", () => {
          const overlay = document.getElementById("l2d-hitbox-overlay");
          if (overlay && !hitboxCb.checked) {
            overlay.innerHTML = "";
          }
        });
      }
      const oathCb = document.getElementById("oathModeCheckbox");
      if (oathCb) {
        oathCb.checked = preferences.getItem("oathMode") === "true";
        oathCb.addEventListener("change", () => {
          preferences.setItem("oathMode", oathCb.checked);
        });
      }
      const subCb = document.getElementById("showSubtitlesCheckbox");
      if (subCb) {
        const savedSub = preferences.getItem("showSubtitles");
        subCb.checked = savedSub === null ? true : savedSub === "true";
        subCb.addEventListener("change", () => {
          preferences.setItem("showSubtitles", subCb.checked);
          this.renderSubtitle(this.subtitleText);
        });
      }
    }
  };
  installCatalogMethods(Viewer);
  installQaMethods(Viewer);
  installModesMethods(Viewer);
  installSelectorMethods(Viewer);
  installAudioMethods(Viewer);
  installInteractionMethods(Viewer);
  installAnimationMethods(Viewer);

  // src/viewer/desktop-host.ts
  function parseDesktopWindow(value) {
    if (!value || typeof value !== "object") return null;
    const layout = value;
    return Object.keys(layout).length === 4 && layout.version === 1 && Number.isInteger(layout.width) && layout.width >= 320 && layout.width <= 8192 && Number.isInteger(layout.height) && layout.height >= 240 && layout.height <= 8192 && ["normal", "maximized", "fullscreen"].includes(layout.state) ? layout : null;
  }
  function bindDesktopHost() {
    const host = window;
    const channel = host.nagamiDesktop && host.chrome?.webview;
    if (!channel) return void 0;
    let saveDock;
    channel.addEventListener("message", async ({ data }) => {
      if (data?.type !== "close" || typeof data.requestId !== "string" || !/^[0-9a-f]{32}$/.test(data.requestId)) return;
      const layout = parseDesktopWindow(data.window);
      let saved = false;
      try {
        saveDock?.();
        if (layout && hasFileProfile() && saveDock) preferences.setItem("desktopWindow", JSON.stringify(layout));
        saved = await flush();
      } catch {
      } finally {
        channel.postMessage({ type: "closed", requestId: data.requestId, saved });
      }
    });
    return (saveDockState) => {
      saveDock = saveDockState;
      document.addEventListener("keydown", (event) => {
        if (event.defaultPrevented || event.repeat) return;
        if (event.key === "F11") {
          event.preventDefault();
          channel.postMessage({ type: "toggleFullscreen" });
        } else if (event.key === "Escape" && !document.querySelector("dialog[open], #charModal.open")) {
          channel.postMessage({ type: "leaveFullscreen" });
        }
      });
      let layout = null;
      try {
        layout = parseDesktopWindow(JSON.parse(preferences.getItem("desktopWindow") ?? "null"));
      } catch {
      }
      channel.postMessage({ type: "ready", window: layout });
    };
  }

  // src/viewer/bootstrap.ts
  function startViewer() {
    window.selectBG = selectBG;
    window.reloadAnimation = reloadAnimation;
    const viewer = new Viewer();
    window.viewerInstance = viewer;
    if (Array.isArray(window.viewerRuntimeData?.backgroundData) && window.viewerRuntimeData.backgroundData.length > 0) {
      selectBG(preferences.getItem("selectedBg") || window.viewerRuntimeData.backgroundData[0]);
    }
    return viewer;
  }
  window.selectBG = selectBG;
  window.reloadAnimation = reloadAnimation;
  window.Viewer = Viewer;
  if (typeof document !== "undefined") {
    const boot = async () => {
      const desktopReady = bindDesktopHost();
      await initializePreferences(Boolean(desktopReady));
      const viewer = startViewer();
      desktopReady?.(() => viewer.saveDockState());
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else if (document.readyState === "interactive" || document.readyState === "complete") {
      void boot();
    }
  }
})();
