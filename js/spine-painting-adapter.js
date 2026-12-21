(function (root) {
    'use strict';

    const LAYERS = ['lafei_12B', 'lafei_12T'];
    let runtimePromise = null;

    function loadRuntime() {
        if (root.spine?.webgl?.SceneRenderer) return Promise.resolve(root.spine);
        if (!runtimePromise) {
            runtimePromise = root.fetch('./assets/spine-probe/runtime/spine-webgl-3.8.js')
                .then(response => {
                    if (!response.ok) throw new Error('Local Spine runtime is unavailable.');
                    return response.text();
                })
                .then(source => {
                    const script = root.document.createElement('script');
                    script.textContent = source;
                    root.document.head.appendChild(script);
                    script.remove();
                    if (!root.spine?.webgl?.SceneRenderer) throw new Error('Spine 3.8 runtime did not initialize.');
                    return root.spine;
                })
                .catch(error => {
                    runtimePromise = null;
                    throw error;
                });
        }
        return runtimePromise;
    }

    function createAbortError() {
        const error = new Error('Spine startup was cancelled.');
        error.name = 'AbortError';
        return error;
    }

    class SpinePaintingAdapter {
        constructor(canvas, assetRoot) {
            this.canvas = canvas;
            this.assetRoot = assetRoot;
            this.runtime = root.spine;
            this.raf = 0;
            this.disposed = false;
            this.layers = [];
            this.assetManager = null;
            this.renderer = null;
            this.previousTime = 0;
            this.startupPromise = null;
            this.startupResolve = null;
            this.startupReject = null;
            this.startupSettled = false;
            this.lastCanvasWidth = 0;
            this.lastCanvasHeight = 0;
            this.lastDevicePixelRatio = 0;
            this.handleContextLost = event => {
                event.preventDefault();
                this.dispose();
                this.onContextLost?.();
            };
            this.handleResize = () => this.resize();
            this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
            root.addEventListener?.('resize', this.handleResize);
        }

        start() {
            if (this.startupPromise) return this.startupPromise;
            this.startupPromise = new Promise((resolve, reject) => {
                this.startupResolve = resolve;
                this.startupReject = reject;
            });
            if (this.disposed) {
                this.settleStartup(createAbortError());
                return this.startupPromise;
            }
            loadRuntime().then(runtime => {
                if (this.disposed) return;
                this.runtime = runtime;
                this.startWithRuntime();
            }).catch(error => {
                if (this.disposed) return;
                this.settleStartup(error);
                this.dispose();
            });
            return this.startupPromise;
        }

        settleStartup(error = null, value = undefined) {
            if (this.startupSettled) return;
            this.startupSettled = true;
            const resolve = this.startupResolve;
            const reject = this.startupReject;
            this.startupResolve = null;
            this.startupReject = null;
            if (error) reject?.(error);
            else resolve?.(value);
        }

        startWithRuntime() {
            if (this.disposed) {
                this.settleStartup(createAbortError());
                return;
            }
            let gl;
            try {
                gl = this.canvas.getContext('webgl', {
                    alpha: true,
                    premultipliedAlpha: true,
                    antialias: true,
                    preserveDrawingBuffer: false
                });
            } catch (_) {
                gl = null;
            }
            if (!gl) {
                const error = new Error('WebGL is unavailable.');
                this.settleStartup(error);
                this.dispose();
                return;
            }

            try {
                this.renderer = new this.runtime.webgl.SceneRenderer(this.canvas, gl, true);
                this.assetManager = new this.runtime.webgl.AssetManager(this.renderer.context, this.assetRoot);
                for (const name of LAYERS) {
                    this.assetManager.loadBinary(name + '.skel.bytes');
                    this.assetManager.loadTextureAtlas(name + '.atlas');
                }
            } catch (error) {
                this.settleStartup(error);
                this.dispose();
                return;
            }

            const poll = () => {
                    if (this.disposed) return;
                    if (this.assetManager.hasErrors()) {
                        const error = new Error(JSON.stringify(this.assetManager.getErrors()));
                        this.settleStartup(error);
                        this.dispose();
                        return;
                    }
                    if (!this.assetManager.isLoadingComplete()) {
                        this.raf = root.requestAnimationFrame(poll);
                        return;
                    }
                    try {
                        for (const name of LAYERS) {
                            const atlas = this.assetManager.get(name + '.atlas');
                            const binary = this.assetManager.get(name + '.skel.bytes');
                            const data = new this.runtime.SkeletonBinary(
                                new this.runtime.AtlasAttachmentLoader(atlas)
                            ).readSkeletonData(binary);
                            const skeleton = new this.runtime.Skeleton(data);
                            const state = new this.runtime.AnimationState(
                                new this.runtime.AnimationStateData(data)
                            );
                            const normal = data.findAnimation('normal');
                            if (!normal) throw new Error(name + ' has no normal animation.');
                            state.setAnimationWith(0, normal, true);
                            this.layers.push({ skeleton, state });
                        }
                        this.resize();
                        this.previousTime = performance.now();
                        this.raf = root.requestAnimationFrame(time => this.draw(time));
                        this.settleStartup(null, { started: true });
                    } catch (error) {
                        this.settleStartup(error);
                        this.dispose();
                    }
                };
                this.raf = root.requestAnimationFrame(poll);
        }

        resize() {
            if (this.disposed || !this.renderer) return;
            const bounds = this.canvas.getBoundingClientRect();
            const ratio = Math.min(root.devicePixelRatio || 1, 2);
            const width = Math.max(1, Math.round(bounds.width * ratio));
            const height = Math.max(1, Math.round(bounds.height * ratio));
            if (width === this.lastCanvasWidth && height === this.lastCanvasHeight &&
                ratio === this.lastDevicePixelRatio) return;
            this.lastCanvasWidth = width;
            this.lastCanvasHeight = height;
            this.lastDevicePixelRatio = ratio;
            if (this.canvas.width !== width) this.canvas.width = width;
            if (this.canvas.height !== height) this.canvas.height = height;
            this.renderer.camera.viewportWidth = width;
            this.renderer.camera.viewportHeight = height;
            this.renderer.camera.zoom = Math.max(1864 / width, 1393 / height) * 1.08;
            this.renderer.camera.position.x = -1;
            this.renderer.camera.position.y = 330;
            this.renderer.camera.update();
        }

        draw(now) {
            if (this.disposed || !this.renderer) return;
            const delta = Math.min((now - this.previousTime) / 1000, 0.1);
            this.previousTime = now;
            for (const layer of this.layers) {
                layer.state.update(delta);
                layer.state.apply(layer.skeleton);
                layer.skeleton.updateWorldTransform();
            }
            const gl = this.renderer.context.gl;
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            this.renderer.begin();
            for (const layer of this.layers) this.renderer.drawSkeleton(layer.skeleton, true);
            this.renderer.end();
            this.raf = root.requestAnimationFrame(time => this.draw(time));
        }

        dispose() {
            if (this.disposed) return;
            this.disposed = true;
            this.settleStartup(createAbortError());
            if (this.raf) root.cancelAnimationFrame(this.raf);
            this.raf = 0;
            if (this.assetManager) {
                try { this.assetManager.dispose(); } catch (_) {}
            }
            if (this.renderer) {
                try { this.renderer.dispose(); } catch (_) {}
            }
            this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
            root.removeEventListener?.('resize', this.handleResize);
            this.layers = [];
            this.assetManager = null;
            this.renderer = null;
            this.canvas.remove();
        }
    }

    root.SpinePaintingAdapter = SpinePaintingAdapter;
})(typeof window !== 'undefined' ? window : globalThis);
