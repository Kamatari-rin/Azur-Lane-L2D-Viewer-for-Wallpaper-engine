import type { ShipSkinRepository, SkinRef } from '../domain/index.js';

export type Representation = 'static' | 'live2d' | 'spine';
export type SkinTransform = { x: number; y: number; scale: number };

export const DEFAULT_TRANSFORM: Readonly<SkinTransform> = Object.freeze({ x: 0, y: 0, scale: 1 });
export const TRANSFORM_LIMITS = { x: [-2, 2], y: [-2, 2], scale: [0.1, 5] } as const;

export function skinTransformKey(repository: ShipSkinRepository, ref: SkinRef, representation: Representation) {
    const identity = repository.resolvePresentation(ref)?.canonical ?? repository.getSkin(ref);
    if (!identity || ![identity.shipId, identity.skinId].every(id => /^[0-9]{1,32}$/.test(id))) return null;
    return `skinTransform_aljp_${identity.shipId}_${identity.skinId}_${representation}`;
}

export function parseSkinTransform(serialized: string | null): Readonly<SkinTransform> {
    if (!serialized || serialized.length > 256) return DEFAULT_TRANSFORM;
    try {
        const value = JSON.parse(serialized);
        if (!value || value.version !== 1 || Object.keys(value).length !== 4) return DEFAULT_TRANSFORM;
        const { x, y, scale } = value;
        if ([x, y, scale].every(Number.isFinite) &&
            x >= -2 && x <= 2 && y >= -2 && y <= 2 && scale >= 0.1 && scale <= 5) {
            return { x, y, scale };
        }
    } catch { /* Invalid browser settings use the baseline composition. */ }
    return DEFAULT_TRANSFORM;
}

export function composeSkinTransform(base: SkinTransform, adjustment: Readonly<SkinTransform>, width: number, height: number) {
    return {
        x: base.x + adjustment.x * width,
        y: base.y + adjustment.y * height,
        scale: base.scale * adjustment.scale,
    };
}
