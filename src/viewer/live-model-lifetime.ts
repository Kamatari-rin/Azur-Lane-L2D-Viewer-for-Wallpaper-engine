interface Controller {
    trigger(...args: unknown[]): Promise<boolean>;
    destroy(): void;
}
interface Model {
    destroy(options: { children: boolean; texture: boolean; baseTexture: boolean }): void;
}

// Nagami reads motionManager.state after awaiting model.motion(), including
// internal triggers from idle variants. Keep the manager alive until they settle.
const pending = new WeakMap<Controller, Set<Promise<boolean>>>();

export function trackMotions(controller: Controller) {
    const active = new Set<Promise<boolean>>();
    pending.set(controller, active);
    const trigger = controller.trigger.bind(controller);
    controller.trigger = async (...args) => {
        if (!pending.has(controller)) return false;
        const motion = trigger(...args);
        active.add(motion);
        try {
            return await motion;
        } finally {
            active.delete(motion);
        }
    };
}

export function releaseLiveModel(viewer: {
    nagamiController: Controller | null;
    model: Model | null;
    app: { stage: { removeChild(model: Model): void } };
}) {
    const { nagamiController: controller, model } = viewer;
    viewer.nagamiController = null;
    viewer.model = null;
    if (model) {
        try { viewer.app.stage.removeChild(model); } catch { /* Already detached. */ }
    }
    const destroy = () => {
        try { controller?.destroy(); } catch { /* Continue releasing the detached model. */ }
        try { model?.destroy({ children: true, texture: false, baseTexture: false }); }
        catch { /* A superseded load may have released the textures. */ }
    };
    const active = controller && pending.get(controller);
    if (controller) pending.delete(controller);
    if (active?.size) void Promise.allSettled(active).then(destroy);
    else destroy();
}
