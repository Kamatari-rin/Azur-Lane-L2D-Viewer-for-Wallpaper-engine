(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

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
    const groups = /* @__PURE__ */ new Map();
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
      const group = groups.get(row.shipId) || [];
      group.push(row);
      groups.set(row.shipId, group);
    }
    return groups;
  }

  // src/viewer/catalog.ts
  var HIDDEN_DOCK_ALTERNATIVES = /* @__PURE__ */ new Set(["900001", "900330"]);
  function configureDockFrame(visual, frame) {
    const variant = frame?.match(/_(5_0|4_0|4_1|3_1|5)\.png$/);
    if (variant) visual.dataset.frame = variant[1];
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
        const densityPreference = localStorage.getItem("dockDensity");
        this.setDockDensity(densityPreference || "compact");
        if (densityControls) {
          for (const button of densityControls.querySelectorAll("[data-dock-density]")) {
            button.onclick = () => this.setDockDensity(button.dataset.dockDensity);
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
        if (buildRevision !== this.dockBuildRevision) return;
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
          appendDecorationImage(decoration?.frame, "dock-layer-frame");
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
          appendStaticLayer(decoration.frame, "dock-layer-frame");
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
        if (summary) summary.textContent = totalShips + " JP ships \xB7 " + this.dockCatalog.length + " local Live2D skins";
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
        const saved = localStorage.getItem(viewerKey);
        const portrait = localStorage.getItem(portraitKey);
        let preferred = resolve(saved) || resolve(portrait);
        const alias = this.shipAliases?.get(String(id));
        if (alias && resolve(alias.skinId)) {
          const old = alias.legacyShipId;
          const marker = "migratedShip_" + old;
          if (!localStorage.getItem(marker)) {
            const animation = "spineAnimationEnabled_";
            const enabled = localStorage.getItem(animation + old);
            if (enabled != null && localStorage.getItem(animation + alias.skinId) == null)
              localStorage.setItem(animation + alias.skinId, enabled);
            if (!preferred && (localStorage.getItem("viewerDefaultSkin_" + old) === old || localStorage.getItem("dockPortrait_" + old) === old)) {
              preferred = resolve(alias.skinId);
              localStorage.setItem(viewerKey, preferred.skinId);
              localStorage.setItem(portraitKey, preferred.skinId);
            }
            localStorage.setItem(marker, "1");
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
          if (skin) localStorage.setItem(prefix + id, skin.skinId);
          else localStorage.removeItem(prefix + id);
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
      setDockDensity(density) {
        const allowed = ["large", "medium", "compact"];
        const selected = allowed.includes(density) ? density : "compact";
        const dock = document.getElementById("dockView");
        if (dock) dock.dataset.density = selected;
        localStorage.setItem("dockDensity", selected);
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
          const saved = localStorage.getItem("viewerSkinRailCollapsed");
          setCollapsed(saved === null ? narrow.matches : saved === "true");
        };
        restore();
        narrow.addEventListener("change", restore);
        toggle.addEventListener("click", () => {
          setCollapsed(!content.hidden);
          localStorage.setItem("viewerSkinRailCollapsed", String(content.hidden));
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
        const saved = localStorage.getItem(key);
        if (DUALFORM_MODES.has(saved)) return saved;
        if (localStorage.getItem("spineAnimationEnabled_" + String(CONFIRMED_DUALFORM_PAIRS[String(shipId2)]?.spineSkinId || "")) === "true") {
          return "spine";
        }
        return localStorage.getItem("spineAnimationEnabled_" + String(skinId2)) === "false" ? "static" : "live2d";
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
          const records = JSON.parse(localStorage.getItem("manualQaReports") || "[]");
          return Array.isArray(records) ? records.filter((item) => item && typeof item === "object") : [];
        } catch (_) {
          return [];
        }
      },
      setQaMode(enabled) {
        this.qaModeEnabled = Boolean(enabled);
        localStorage.setItem("qaModeEnabled", String(this.qaModeEnabled));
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
        const status = document.getElementById("qaModeStatus");
        const navigation = document.getElementById("qaModeNavigation");
        const reportButton = document.getElementById("qaReportButton");
        const exportButton = document.getElementById("qaExportReportsButton");
        const reports = this.qaReports();
        if (status) {
          status.hidden = !enabled || !shipOpen;
          status.textContent = index >= 0 ? `Ship ${index + 1} / ${ids.length}` : `Ship \u2014 / ${ids.length}`;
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
        localStorage.setItem("manualQaReports", JSON.stringify(records));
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
            localStorage.setItem("manualQaReports", JSON.stringify(this.qaReports().filter((value) => value.id !== record.id)));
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

  // src/viewer/modes.ts
  function installModesMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
      openDockShip(shipId2) {
        const id = String(shipId2);
        const skins = this.unifiedSkinsForShip(id);
        const skin = this.preferredSkin(id, skins) || skins.find((item) => item.isDefault) || skins[0];
        if (skin) {
          this.selectUnifiedSkin(id, skin.skinId);
          return;
        }
        this.loadDockPortraitFallback(id);
      },
      selectUnifiedSkin(shipId2, skinId2) {
        this.viewerGeneration += 1;
        const modeIntentRevision = ++this.modeIntentRevision;
        const id = String(shipId2);
        const skin = this.unifiedSkinsForShip(id).find((item) => item.skinId === String(skinId2) || item.sourceSkinIds?.includes(String(skinId2)));
        if (!skin) return false;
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
          this.loadCharacter(skin.folder);
          this.updateQaControls();
          return true;
        }
        if (skin.mode === "dual" && skin.folder && skin.staticAvailable && !(id === "960003" && skin.skinId === "9600032")) {
          this.currentStaticSkin = null;
          this.selectedDualSkinFolder = skin.folder;
          document.body.classList.remove("static-viewer-mode");
          this.showSpineAnimationControl("", "Static / Dynamic");
          const saved = localStorage.getItem("spineAnimationEnabled_" + skin.skinId) !== "false";
          const checkbox = document.getElementById("spineAnimationCheckbox");
          if (checkbox) checkbox.checked = saved;
          if (saved) {
            Promise.resolve(this.loadCharacter(skin.folder)).catch(() => {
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
          const saved = this.qaModeEnabled || localStorage.getItem("spineAnimationEnabled_" + skin.skinId) === "true";
          const checkbox = document.getElementById("spineAnimationCheckbox");
          if (checkbox) checkbox.checked = saved;
          Promise.resolve(this.loadCharacter(skin.folder)).then(() => {
            if (this.modeIntentRevision !== modeIntentRevision || this.currentViewerShipId !== id || this.currentUnifiedSkinId !== skin.skinId || document.getElementById("spineAnimationCheckbox")?.checked !== saved || !this.qaModeEnabled && localStorage.getItem("spineAnimationEnabled_" + skin.skinId) === "true" !== saved) return;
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
          const saved = localStorage.getItem("spineAnimationEnabled_" + skin.skinId) === "true";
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
      selectDualFormMode(mode) {
        const id = String(this.currentViewerShipId || "");
        const skin = this.unifiedSkinsForShip(id).find((item) => item.skinId === String(this.currentUnifiedSkinId || ""));
        if (!skin || skin.mode !== "dualform" || !DUALFORM_MODES.has(mode)) return false;
        const revision = ++this.modeIntentRevision;
        ++this.viewerGeneration;
        this.currentDualFormMode = mode;
        localStorage.setItem(`dualFormMode_${id}_${skin.skinId}`, mode);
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
            localStorage.setItem(`dualFormMode_${id}_${skin.skinId}`, "static");
            const currentSelect = document.getElementById("dualFormModeSelect");
            if (currentSelect) currentSelect.value = "static";
            this.setDualFormLegacyCheckboxHidden(true);
            this.loadStaticShipSkin(id, skin);
            this.showSpineAnimationControl("Live2D unavailable. Showing Static.", "Static / Live2D / Spine");
          };
          let loadResult;
          try {
            loadResult = this.loadCharacter(skin.folder);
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
        const status = document.getElementById("spineAnimationStatus");
        const labelNode = document.getElementById("spineAnimationLabel");
        const legacyToggle = document.getElementById("spineAnimationLegacyToggle");
        if (control) control.hidden = false;
        if (status) status.textContent = message;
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
        const on = Boolean(enabled);
        if (checkbox) checkbox.checked = isDualFormSpine ? false : on;
        if (options.persist !== false) localStorage.setItem("spineAnimationEnabled_" + skinId2, String(on));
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
          Promise.resolve(this.loadCharacter(selectedSkin.folder)).then(() => {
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
          if (options.persist !== false) localStorage.setItem("spineAnimationEnabled_" + skinId2, "false");
          if (isGoldenHindDual) {
            const folder = this.resolveGoldenHindFolder();
            if (!folder) {
              this.fallbackSpinePainting("Golden Hind Live2D package is unavailable.");
              return;
            }
            Promise.resolve(this.loadCharacter(folder)).then(() => {
              if (this.modeIntentRevision === modeIntentRevision && this.currentViewerShipId === "960003" && this.currentUnifiedSkinId === "9600032" && document.getElementById("spineAnimationCheckbox")?.checked === false && localStorage.getItem("spineAnimationEnabled_9600032") !== "true") {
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
          this.showSpineAnimationControl("Spine 3.8.99 \xB7 normal loop", controlLabel);
        }).catch((error) => {
          if (this.viewerGeneration !== generation || this.spinePainting !== adapter) return;
          console.warn("Laffey Spine animation unavailable. Showing the static JP illustration.", error);
          this.fallbackSpinePainting("Animation unavailable. Showing the static illustration.");
        });
      },
      fallbackSpinePainting(message) {
        const modeIntentRevision = ++this.modeIntentRevision;
        const isGoldenHindDual = this.currentViewerShipId === "960003" && String(this.currentUnifiedSkinId) === "9600032";
        this.stopSpinePainting();
        if (!this.qaModeEnabled) {
          localStorage.setItem("spineAnimationEnabled_" + String(this.currentUnifiedSkinId || ""), "false");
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
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopSpinePainting();
        this.app?.stop?.();
        if (this._nagamiTicker) {
          this.app.ticker.remove(this._nagamiTicker);
          this._nagamiTicker = null;
        }
        if (this.nagamiController) {
          try {
            this.nagamiController.destroy();
          } catch (_) {
          }
          this.nagamiController = null;
        }
        if (this.model) {
          const model = this.model;
          this.model = null;
          try {
            this.app.stage.removeChild(model);
          } catch (_) {
          }
          try {
            model.destroy({ children: true, texture: false, baseTexture: false });
          } catch (_) {
          }
        }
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
        if (dock) dock.hidden = true;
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
        if (dock) dock.hidden = false;
        if (back) back.hidden = true;
        this.updateRarityBadge(null);
        this.updateQaControls();
        if (!document.getElementById("dockGrid")?.childElementCount) this.buildDockCatalog();
      },
      updateRarityBadge(shipId2) {
        const badge = document.getElementById("shipRarityBadge");
        if (!badge) return;
        const rarity = this.dockShipMeta?.[String(shipId2)]?.rarity;
        const labels = { 6: "UR", 5: "SSR", 4: "SR", 3: "R", 2: "N" };
        const label = labels[Number(rarity)];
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
          favs = JSON.parse(localStorage.getItem("favoriteSkins") || "[]");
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
            localStorage.setItem("favoriteSkins", JSON.stringify(favs));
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
        const status = document.getElementById("localVoiceStatus");
        if (!grid) return;
        grid.replaceChildren();
        const cues = this.localVoiceMetadata?.cues;
        const heading = status?.closest(".local-voice-heading");
        const available = this.localVoiceMode && Array.isArray(cues) && this.localVoiceMetadata?.language === "ja-JP";
        grid.hidden = !available;
        if (heading) heading.hidden = !available;
        if (!available) {
          if (status) status.textContent = "No local Japanese WAV package loaded.";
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
        if (status) {
          const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
          status.textContent = playableCount ? `${playableCount} WAV clips \xB7 ${mappings.confirmed} confirmed, ${mappings.derived} inferred` : "No valid local Japanese WAV clips found.";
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
              const status = document.getElementById("viewerQuoteStatus");
              if (status) {
                status.hidden = false;
                status.textContent = `Voice playback failed for this local audio file (${audio.error?.code || "play rejected"}).`;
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
        const status = document.getElementById("localVoiceStatus");
        if (status) {
          const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
          status.textContent = `${this.localVoiceMetadata.cues.length} WAV clips \xB7 ${mappings.confirmed} confirmed, ${mappings.derived} inferred`;
        }
        this.playAudioSource(source, button, () => {
          if (status) status.textContent = "Playback failed. Check Edge audio permissions and try again.";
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
          const status = document.getElementById("viewerQuoteStatus");
          if (status) {
            status.hidden = false;
            status.textContent = "This local Japanese voice file could not be played.";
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
          Object.assign(overlay.style, {
            position: "fixed",
            inset: "0",
            pointerEvents: "none",
            zIndex: "900",
            overflow: "hidden"
          });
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
          const color = isDrag ? "#38bdf8" : "#fbbf24";
          const bg = isDrag ? "rgba(56, 189, 248, 0.14)" : "rgba(251, 191, 36, 0.14)";
          html += `<div style="position:absolute;left:${Math.round(left)}px;top:${Math.round(top)}px;width:${Math.round(w)}px;height:${Math.round(h)}px;border:2px solid ${color};background:${bg};border-radius:4px;box-sizing:border-box;">
                        <span style="position:absolute;top:2px;left:2px;background:${color};color:#0b131e;font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px;white-space:nowrap;">${id}</span>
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
          if (e.target.closest("#sidebar, #skinRail, #dockBackBtn, #charModal, #selector, #toggleSidebarBtn")) return;
          dragStart = { x: e.clientX, y: e.clientY };
          hasMoved = false;
          activeDragPart = null;
          const disableCb = document.getElementById("disableInteractions");
          const modelCb = document.getElementById("modelPositionCheckbox");
          const bgCb = document.getElementById("backgroundPositionCheckbox");
          const canInteract = this.model && (!disableCb || !disableCb.checked) && (!modelCb || !modelCb.checked) && (!bgCb || !bgCb.checked);
          if (canInteract && this.nagamiController) {
            const pt = getCanvasCoords(e.clientX, e.clientY);
            this.nagamiController.setPointerDown(true);
            activeDragPart = this.nagamiController.pressDragPart(pt.x, pt.y);
          }
          const mousemove = (ev) => {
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
              const curX = parseFloat(localStorage.getItem("modelOffsetX_" + charKey) || 0) + ev.movementX;
              const curY = parseFloat(localStorage.getItem("modelOffsetY_" + charKey) || 0) + ev.movementY;
              localStorage.setItem("modelOffsetX_" + charKey, curX);
              localStorage.setItem("modelOffsetY_" + charKey, curY);
              this.applyModelTransform();
            }
            if (bgCb && bgCb.checked) {
              const style = document.getElementById("backgroundImagePosition").style;
              const x = parseInt(style.left || 0) + ev.movementX;
              const y = parseInt(style.top || 0) + ev.movementY;
              style.left = x + "px";
              style.top = y + "px";
              localStorage.setItem("backgroundX", x);
              localStorage.setItem("backgroundY", y);
            }
          };
          const mouseup = (ev) => {
            window.removeEventListener("mousemove", mousemove);
            window.removeEventListener("mouseup", mouseup);
            if (canInteract && this.nagamiController) {
              const pt = getCanvasCoords(ev.clientX, ev.clientY);
              this.nagamiController.setPointerDown(false);
              if (activeDragPart) {
                this.nagamiController.releaseDragPointer(pt.x, pt.y);
                activeDragPart = null;
                dragStart = null;
                return;
              }
              if (!hasMoved && !this.nagamiController.ignoreReact) {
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
      async loadCharacter(value) {
        const generation = ++this.viewerGeneration;
        this.stopSpinePainting();
        this.app?.start?.();
        const loadSession = this.modelLoadSession = { generation };
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        this.currentCharFolder = value;
        this.voiceSession = loadSession;
        const catalogEntry = this.dockCatalog.find((item) => item.folder === value);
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
        localStorage.setItem("selectedCharacter", value);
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
            localStorage.setItem("selectedBg", fileName);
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
        if (this.nagamiController) {
          this.nagamiController.destroy();
          this.nagamiController = null;
        }
        if (this.model) {
          this.app.stage.removeChild(this.model);
          try {
            this.model.destroy({ children: true, texture: false, baseTexture: false });
          } catch (_) {
          }
          this.model = null;
        }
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
          this.applyModelTransform();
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
            this.nagamiController.setFocusEnabled(!!document.getElementById("lookAtPointerCheckbox")?.checked);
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
      this.qaModeEnabled = localStorage.getItem("qaModeEnabled") === "true";
      this.qaShipIndex = 0;
      this.voiceVolume = parseFloat(localStorage.getItem("voiceVolume") ?? 0.7);
      this.focusTarget = { x: 0, y: 0 };
      this.focusCurrent = { x: 0, y: 0 };
      this.focusVelocity = { x: 0, y: 0 };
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
        const savedChar = localStorage.getItem("selectedCharacter");
      }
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
    applyModelTransform() {
      if (!this.model) return;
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
      const savedPct = parseFloat(localStorage.getItem("modelSizePct_" + charKey));
      const pct = !isNaN(savedPct) && savedPct > 0 ? savedPct : 100;
      const finalScale = officialScale * (pct / 100);
      const sizeSlider = document.getElementById("modelSizeSlider");
      const sizeVal = document.getElementById("modelSizeVal");
      if (sizeSlider) sizeSlider.value = Math.round(pct);
      if (sizeVal) sizeVal.textContent = Math.round(pct);
      this.model.anchor.set(0.5, 0.5);
      this.model.scale.set(finalScale, finalScale);
      const manualOffsetX = parseFloat(localStorage.getItem("modelOffsetX_" + charKey) || 0);
      const manualOffsetY = parseFloat(localStorage.getItem("modelOffsetY_" + charKey) || 0);
      this.model.position.set(officialPosX + manualOffsetX, officialPosY + manualOffsetY);
    }
    resetView() {
      const charKey = this.currentCharFolder || "default";
      localStorage.removeItem("modelSizePct_" + charKey);
      localStorage.removeItem("modelOffsetX_" + charKey);
      localStorage.removeItem("modelOffsetY_" + charKey);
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
            this.nagamiController.setFocusEnabled(lookCb.checked);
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
          Object.assign(btn.style, {
            background: char === "ALL" ? "#26a9e0" : "#222632",
            color: char === "ALL" ? "#0b131e" : "#e2e8f0",
            border: "1px solid #32384a",
            borderRadius: "4px",
            padding: "4px 8px",
            fontSize: "12px",
            fontWeight: "700",
            cursor: "pointer"
          });
          btn.addEventListener("click", () => {
            Array.from(alphaBar.children).forEach((b) => {
              b.style.background = "#222632";
              b.style.color = "#e2e8f0";
            });
            btn.style.background = "#26a9e0";
            btn.style.color = "#0b131e";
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
          localStorage.setItem("voiceVolume", this.voiceVolume);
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
          localStorage.setItem("modelSizePct_" + charKey, pct);
          this.applyModelTransform();
        });
      }
      const bgImg = document.getElementById("backgroundImage");
      const bgSlider = document.getElementById("backgroundSizeSlider");
      const bgVal = document.getElementById("bgSizeVal");
      const initBgSize = parseFloat(localStorage.getItem("backgroundSize") ?? 100);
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
          localStorage.setItem("backgroundSize", val);
        });
      }
      const bgPos = document.getElementById("backgroundImagePosition");
      if (bgPos) {
        bgPos.style.left = parseFloat(localStorage.getItem("backgroundX") || 0) + "px";
        bgPos.style.top = parseFloat(localStorage.getItem("backgroundY") || 0) + "px";
      }
      setInterval(() => {
        const chatterCb = document.getElementById("idleChatterCheckbox");
        if (chatterCb && chatterCb.checked && this.model) {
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
        oathCb.checked = localStorage.getItem("oathMode") === "true";
        oathCb.addEventListener("change", () => {
          localStorage.setItem("oathMode", oathCb.checked);
        });
      }
      const subCb = document.getElementById("showSubtitlesCheckbox");
      if (subCb) {
        const savedSub = localStorage.getItem("showSubtitles");
        subCb.checked = savedSub === null ? true : savedSub === "true";
        subCb.addEventListener("change", () => {
          localStorage.setItem("showSubtitles", subCb.checked);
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

  // src/viewer/bootstrap.ts
  function startViewer() {
    window.selectBG = selectBG;
    window.reloadAnimation = reloadAnimation;
    const viewer = new Viewer();
    window.viewerInstance = viewer;
    if (Array.isArray(window.viewerRuntimeData?.backgroundData) && window.viewerRuntimeData.backgroundData.length > 0) {
      selectBG(localStorage.getItem("selectedBg") || window.viewerRuntimeData.backgroundData[0]);
    }
    return viewer;
  }
  window.selectBG = selectBG;
  window.reloadAnimation = reloadAnimation;
  window.Viewer = Viewer;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startViewer, { once: true });
    } else if (document.readyState === "interactive" || document.readyState === "complete") {
      startViewer();
    }
  }
})();
