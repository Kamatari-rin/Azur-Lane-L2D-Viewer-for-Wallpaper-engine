// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
if (typeof window !== 'undefined' && typeof PIXI !== 'undefined') window.PIXI = PIXI;

export const CONFIRMED_DUALFORM_PAIRS = {
    '30409': { cubismSkinId: '304091', spineSkinId: '304092' },
    '50301': { cubismSkinId: '503011', spineSkinId: '503012' },
    '70502': { cubismSkinId: '705022', spineSkinId: '705023' },
    '80110': { cubismSkinId: '801101', spineSkinId: '801102' },
    '90107': { cubismSkinId: '901073', spineSkinId: '901074' },
    '49902': { cubismSkinId: '499023', spineSkinId: '499024' },
};
export const DUALFORM_MODES = new Set(['static', 'live2d', 'spine']);

if (typeof PIXI !== 'undefined') {
    if (!PIXI.utils.url) PIXI.utils.url = {};
    if (!PIXI.utils.url.resolve) {
        PIXI.utils.url.resolve = function (from, to) {
            return new URL(to, new URL(from, window.location.href)).href;
        };
    }
}

if (typeof window !== 'undefined' && window.Live2DCubismCore && !Live2DCubismCore.Drawables.prototype.isInvertedMask) {
    Live2DCubismCore.Drawables.prototype.isInvertedMask = function (index) {
        return (this.constantFlags[index] & 8) !== 0;
    };
}

function installCubismColorShaders() {
    if (!window.PIXI || !PIXI.live2d || window.PIXI.live2d._colorShadersInstalled) return;
    const { CubismRenderer_WebGL, CubismShader_WebGL } = PIXI.live2d;
    if (!CubismRenderer_WebGL || !CubismShader_WebGL) return;

    PIXI.live2d._colorShadersInstalled = true;
    let currentDrawableIdx = -1;

    const texRegex = /texture2D\(\s*s_texture0\s*,\s*v_texCoord\s*\)\s*\*\s*u_baseColor/;
    const glslHeader = "uniform vec3 u_multiplyColor;uniform vec3 u_screenColor;vec4 drawableColor(vec4 tex){tex.rgb = tex.rgb * u_multiplyColor;tex.rgb = (tex.rgb + u_screenColor * tex.a) - (tex.rgb * u_screenColor);return tex;}";

    const origLoadShader = CubismShader_WebGL.prototype.loadShaderProgram;
    const origGenShaders = CubismShader_WebGL.prototype.generateShaders;
    const origSetupShader = CubismShader_WebGL.prototype.setupShaderProgram;

    CubismShader_WebGL.prototype.loadShaderProgram = function (gl, fragSrc) {
        const patchedSrc = texRegex.test(fragSrc)
            ? fragSrc.replace("void main()", `${glslHeader}void main()`).replace(texRegex, "drawableColor(texture2D(s_texture0, v_texCoord)) * u_baseColor")
            : fragSrc;
        return origLoadShader.call(this, gl, patchedSrc);
    };

    CubismShader_WebGL.prototype.generateShaders = function () {
        origGenShaders.call(this);
        for (let i = 1; i < 4; i++) {
            const set = this._shaderSets && this._shaderSets[i];
            if (set) {
                set.uniformMultiplyColorLocation = this.gl.getUniformLocation(set.shaderProgram, "u_multiplyColor");
                set.uniformScreenColorLocation = this.gl.getUniformLocation(set.shaderProgram, "u_screenColor");
            }
        }
    };
    CubismShader_WebGL.prototype.setupShaderProgram = function (...args) {
        origSetupShader.apply(this, args);
        const drawContext = args[0];
        if (!drawContext || drawContext.getClippingContextBufferForMask() != null) return;

        const hasClip = drawContext.getClippingContextBufferForDraw() != null;
        const isInverted = !!args[12];
        const set = this._shaderSets[1 + (hasClip ? (isInverted ? 2 : 1) : 0)];
        if (!set) return;

        const rawDrawables = drawContext.getModel().getModel().drawables;
        const multiplyColors = rawDrawables.multiplyColors;
        const screenColors = rawDrawables.screenColors;

        if (multiplyColors && screenColors && currentDrawableIdx >= 0) {
            const offset = currentDrawableIdx * 4;
            const r = multiplyColors[offset];
            const g = multiplyColors[offset + 1];
            const b = multiplyColors[offset + 2];
            const isValid = Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && (r > 0.001 || g > 0.001 || b > 0.001);

            if (isValid) {
                this.gl.uniform3f(set.uniformMultiplyColorLocation ?? null, r, g, b);
                this.gl.uniform3f(set.uniformScreenColorLocation ?? null, screenColors[offset] || 0, screenColors[offset + 1] || 0, screenColors[offset + 2] || 0);
            } else {
                this.gl.uniform3f(set.uniformMultiplyColorLocation ?? null, 1.0, 1.0, 1.0);
                this.gl.uniform3f(set.uniformScreenColorLocation ?? null, 0.0, 0.0, 0.0);
            }
        } else {
            this.gl.uniform3f(set.uniformMultiplyColorLocation ?? null, 1.0, 1.0, 1.0);
            this.gl.uniform3f(set.uniformScreenColorLocation ?? null, 0.0, 0.0, 0.0);
        }
    };

    CubismRenderer_WebGL.prototype.doDrawModel = function () {
        this.preDraw();
        const model = this.getModel();
        if (this._clippingManager) this._clippingManager.setupClippingContext(model, this);

        const count = model.getDrawableCount();
        const renderOrders = model.getDrawableRenderOrders();
        for (let i = 0; i < count; i++) {
            this._sortedDrawableIndexList[renderOrders[i]] = i;
        }

        const clipList = this._clippingManager ? this._clippingManager.getClippingContextListForDraw() : null;
        for (let i = 0; i < count; i++) {
            const idx = this._sortedDrawableIndexList[i];
            if (model.getDrawableDynamicFlagIsVisible(idx)) {
                this.setClippingContextBufferForDraw(clipList ? clipList[idx] : null);
                this.setIsCulling(model.getDrawableCulling(idx));
                currentDrawableIdx = idx;
                this.drawMesh(
                    model.getDrawableTextureIndices(idx),
                    model.getDrawableVertexIndexCount(idx),
                    model.getDrawableVertexCount(idx),
                    model.getDrawableVertexIndices(idx),
                    model.getDrawableVertices(idx),
                    model.getDrawableVertexUvs(idx),
                    model.getDrawableOpacity(idx),
                    model.getDrawableBlendMode(idx),
                    model.getDrawableInvertedMaskBit(idx)
                );
            }
        }
    };
}
//installCubismColorShaders();
export function smoothDamp(current, target, velocity, smoothTime, deltaTime) {
    if (smoothTime <= 0) return { value: target, velocity: 0 };
    const omega = 2 / smoothTime;
    const x = omega * deltaTime;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = current - target;
    const temp = (velocity + omega * change) * deltaTime;
    const newVel = (velocity - omega * temp) * exp;
    return { value: target + (change + temp) * exp, velocity: newVel };
}

export function applyParaRangeFocus(x, y, paraRange) {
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
        return Array.isArray(bounds) && bounds.length >= 2
            ? [id, Math.min(Math.max(val, bounds[0]), bounds[1])]
            : [id, val];
    });
}

export class WriteDefaultsManager {
    constructor(coreModel) {
        this.target = coreModel;
        this.channels = new Map();
        this.channelsByTable = new WeakMap();
        this.boundTables = new WeakSet();
        const partCount = coreModel.getPartCount();
        this.partDefaults = new Float32Array(partCount);
        for (let i = 0; i < partCount; i++) {
            this.partDefaults[i] = coreModel.getPartOpacityByIndex(i);
        }
    }

    channelsOf(motionData) {
        let list = this.channelsByTable.get(motionData);
        if (!list) {
            list = (motionData.curves || [])
                .filter(c => c.type === 1 || c.type === 2)
                .map(c => ({ key: `${c.type}:${c.id}`, part: c.type === 2, id: c.id }));
            this.channelsByTable.set(motionData, list);
        }
        return list;
    }

    bind(motionData) {
        if (!motionData || this.boundTables.has(motionData)) return;
        this.boundTables.add(motionData);
        for (const { key, part, id } of this.channelsOf(motionData)) {
            if (this.channels.has(key)) continue;
            const idx = part ? this.target.getPartIndex(id) : this.target.getParameterIndex(id);
            const count = part ? this.target.getPartCount() : this.target.getParameterCount();
            if (idx < 0 || idx >= count) continue;
            const defVal = part ? this.partDefaults[idx] : this.target.getParameterDefaultValue(idx);
            this.channels.set(key, { part, index: idx, value: defVal, release: null });
        }
    }

    apply(motionDataList, dt, fadeSeconds = 0.2) {
        const activeKeys = new Set();
        for (const md of motionDataList) {
            if (!md) continue;
            this.bind(md);
            for (const { key } of this.channelsOf(md)) {
                activeKeys.add(key);
            }
        }

        for (const [key, ch] of this.channels) {
            if (activeKeys.has(key)) {
                ch.release = null;
                continue;
            }
            if (!ch.release) {
                const cur = ch.part ? this.target.getPartOpacityByIndex(ch.index) : this.target.getParameterValueByIndex(ch.index);
                ch.release = { from: cur, elapsed: 0, seconds: fadeSeconds };
            }
            ch.release.elapsed += dt;
            const ratio = ch.release.seconds > 0 ? Math.min(1, Math.max(0, ch.release.elapsed / ch.release.seconds)) : 1;
            const ease = ratio <= 0 ? 0 : (ratio >= 1 ? 1 : 0.5 - 0.5 * Math.cos(ratio * Math.PI));
            const nextVal = ch.release.from + (ch.value - ch.release.from) * ease;

            if (ch.part) {
                this.target.setPartOpacityByIndex(ch.index, nextVal);
            } else {
                this.target.setParameterValueByIndex(ch.index, nextVal);
            }
        }
    }
}
export const QUOTE_BUTTONS = [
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


export const charData = (globalThis as { window?: { viewerRuntimeData?: { charData?: Record<string, string> } } }).window?.viewerRuntimeData?.charData || {};
export const backgroundData = (globalThis as { window?: { viewerRuntimeData?: { backgroundData?: string[] } } }).window?.viewerRuntimeData?.backgroundData || [];

export function selectBG(id: string): void {
    const img = document.getElementById('backgroundImage') || document.querySelector('.backgroundimage') || document.querySelector('#backgroundImagePosition img');
    if (!img) return;
    if (id) {
        (img as HTMLImageElement).src = './assets/bg/' + id;
        img.setAttribute('alt', id);
        (img as HTMLElement).style.display = 'block';
    } else {
        img.removeAttribute('src');
        (img as HTMLElement).style.display = 'none';
    }
}

export function reloadAnimation(): void {
    location.reload();
}
