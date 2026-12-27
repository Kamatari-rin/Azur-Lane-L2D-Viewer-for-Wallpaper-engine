import { preferences } from './preferences.js';
import { DEFAULT_TRANSFORM, parseSkinTransform, TRANSFORM_LIMITS, type SkinTransform } from './skin-transform.js';

type Scene = {
    key: string;
    render: () => void;
    center?: () => Pick<SkinTransform, 'x' | 'y'>;
};
type Field = keyof SkinTransform;
const fields: readonly Field[] = ['x', 'y', 'scale'];
const round = (value: number) => Number(value.toFixed(5));

export class TransformEditor {
    private scene?: Scene;
    private draft?: SkinTransform;
    private pointer?: { id: number; x: number; y: number };
    private readonly open = document.querySelector<HTMLButtonElement>('#adjustModel')!;
    private readonly panel = document.querySelector<HTMLElement>('#modelTransformEditor')!;
    private readonly surface = document.querySelector<HTMLElement>('#modelTransformSurface')!;
    private readonly legacySettings = document.querySelector<HTMLElement>('#viewerModelSettings')!;
    private readonly inputs = {
        x: this.panel.querySelector<HTMLInputElement>('#modelTransformX')!,
        y: this.panel.querySelector<HTMLInputElement>('#modelTransformY')!,
        scale: this.panel.querySelector<HTMLInputElement>('#modelTransformScale')!,
    };
    private readonly save = this.panel.querySelector<HTMLButtonElement>('#modelTransformSave')!;

    constructor(private readonly onEditing: (active: boolean) => void) {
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
        this.panel.querySelector<HTMLButtonElement>('#modelTransformCancel')!.onclick = () => this.finish(true);
        this.panel.querySelector<HTMLButtonElement>('#modelTransformReset')!.onclick = () => {
            Object.assign(this.draft!, DEFAULT_TRANSFORM);
            this.preview();
        };
        this.panel.querySelector<HTMLButtonElement>('#modelTransformCenter')!.onclick = () => {
            const { x, y } = this.scene?.center?.() ?? DEFAULT_TRANSFORM;
            this.update('x', x);
            this.update('y', y);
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
                this.save.disabled = fields.some(name => !this.inputs[name].validity.valid);
            };
        }
        this.surface.onpointerdown = event => {
            if (event.button !== 0 || this.pointer) return;
            event.preventDefault();
            this.surface.setPointerCapture(event.pointerId);
            this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
        };
        this.surface.onpointermove = event => {
            if (!this.draft || this.pointer?.id !== event.pointerId) return;
            const { width, height } = this.surface.getBoundingClientRect();
            this.update('x', this.draft.x + (event.clientX - this.pointer.x) / Math.max(1, width));
            this.update('y', this.draft.y + (event.clientY - this.pointer.y) / Math.max(1, height));
            this.pointer.x = event.clientX;
            this.pointer.y = event.clientY;
            this.preview();
        };
        this.surface.onlostpointercapture = event => {
            if (this.pointer?.id === event.pointerId) this.pointer = undefined;
        };
        this.surface.addEventListener('wheel', event => {
            if (!this.draft) return;
            event.preventDefault();
            const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
            const delta = Math.max(-300, Math.min(300, event.deltaY * units));
            this.update('scale', this.draft.scale * Math.exp(-delta / 500));
            this.preview();
        }, { passive: false });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && this.active) {
                event.preventDefault();
                this.finish(true);
            }
        });
    }

    get active() { return this.draft !== undefined; }
    get value(): Readonly<SkinTransform> {
        return this.draft ?? (this.scene ? parseSkinTransform(preferences.getItem(this.scene.key)) : DEFAULT_TRANSFORM);
    }

    valueFor(key: string | null | undefined) {
        return key && key === this.scene?.key ? this.value : DEFAULT_TRANSFORM;
    }

    attach(scene?: Scene) {
        this.finish();
        this.scene = scene;
        this.updateVisibility();
        scene?.render();
    }

    private update(field: Field, value: number) {
        if (!this.draft || !Number.isFinite(value)) return;
        const [min, max] = TRANSFORM_LIMITS[field];
        this.draft[field] = Math.min(max, Math.max(min, value));
    }

    private preview() {
        this.syncInputs();
        this.scene?.render();
    }

    private syncInputs() {
        if (!this.draft) return;
        for (const field of fields) this.inputs[field].value = String(round(this.draft[field] * 100));
        this.save.disabled = false;
    }

    private finish(focus = false) {
        if (!this.draft) return;
        this.draft = undefined;
        if (this.pointer && this.surface.hasPointerCapture(this.pointer.id)) this.surface.releasePointerCapture(this.pointer.id);
        this.pointer = undefined;
        this.scene?.render();
        this.updateVisibility();
        this.onEditing(false);
        if (focus) this.open.focus();
    }

    private updateVisibility() {
        this.open.hidden = !this.scene || this.active;
        this.panel.hidden = this.surface.hidden = !this.active;
        this.legacySettings.inert = this.active;
    }
}
