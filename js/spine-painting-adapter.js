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
            this.handleContextLost = event => {
                event.preventDefault();
                this.dispose();
                this.onContextLost?.();
            };
            this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
        }

        start() {
            return loadRuntime().then(runtime => {
                this.runtime = runtime;
                return this.startWithRuntime();
            });
        }

        startWithRuntime() {
            if (this.disposed) return Promise.resolve();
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
            if (!gl) return Promise.reject(new Error('WebGL is unavailable.'));

            try {
                this.renderer = new this.runtime.webgl.SceneRenderer(this.canvas, gl, true);
                this.assetManager = new this.runtime.webgl.AssetManager(this.renderer.context, this.assetRoot);
                for (const name of LAYERS) {
                    this.assetManager.loadBinary(name + '.skel.bytes');
                    this.assetManager.loadTextureAtlas(name + '.atlas');
                }
            } catch (error) {
                this.dispose();
                return Promise.reject(error);
            }

            return new Promise((resolve, reject) => {
                const poll = () => {
                    if (this.disposed) return;
                    if (this.assetManager.hasErrors()) {
                        reject(new Error(JSON.stringify(this.assetManager.getErrors())));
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
                        resolve();
                    } catch (error) {
                        reject(error);
                        this.dispose();
                    }
                };
                this.raf = root.requestAnimationFrame(poll);
            });
        }

        resize() {
            if (this.disposed || !this.renderer) return;
            const bounds = this.canvas.getBoundingClientRect();
            const ratio = Math.min(root.devicePixelRatio || 1, 2);
            const width = Math.max(1, Math.round(bounds.width * ratio));
            const height = Math.max(1, Math.round(bounds.height * ratio));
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
            this.resize();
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
            if (this.raf) root.cancelAnimationFrame(this.raf);
            this.raf = 0;
            if (this.assetManager) {
                try { this.assetManager.dispose(); } catch (_) {}
            }
            if (this.renderer) {
                try { this.renderer.dispose(); } catch (_) {}
            }
            this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
            this.layers = [];
            this.assetManager = null;
            this.renderer = null;
            this.canvas.remove();
        }
    }

    root.SpinePaintingAdapter = SpinePaintingAdapter;
})(typeof window !== 'undefined' ? window : globalThis);
