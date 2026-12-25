// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
export function installAudioMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
        clearQuotePlayback() {
                document.querySelectorAll('.quote-card').forEach(card => {
                    card.classList.remove('playing');
                    const bar = card.querySelector('.quote-progress');
                    if (bar) bar.style.width = '0%';
                });
            },

        stopCurrentAudio() {
                this.renderSubtitle('');
                const audio = this.currentAudio;
                if (!audio) return;
                this.currentAudio = null;
                audio.pause();
                audio.currentTime = 0;
                this.clearQuotePlayback();
            },

        playAudioSource(source, activeCard, onRejected = null, transcript = '', resourceContext = null) {
                const originatingContext = resourceContext || this.resourceRuntimeContext?.() || { shipId: '', skinId: '', mode: '' };
                this.stopCurrentAudio();
                this.clearQuotePlayback();
                if (activeCard) activeCard.classList.add('playing');

                const audio = new Audio(source);
                this.lastAudioSource = source;
                audio.volume = this.voiceVolume;
                this.currentAudio = audio;
                let settled = false;
                const finish = (rejected = false) => {
                    if (settled) return;
                    settled = true;
                    if (rejected) {
                        this.recordResourceRuntimeError?.({ action: 'voice-playback', resourcePath: source, stage: audio.error ? 'decode-or-load' : 'playback', errorCode: audio.error?.code || 'play-rejected' }, originatingContext);
                    }
                    if (this.currentAudio !== audio) return;
                    if (activeCard) {
                        activeCard.classList.remove('playing');
                        const bar = activeCard.querySelector('.quote-progress');
                        if (bar) bar.style.width = '0%';
                    }
                    this.currentAudio = null;
                    this.renderSubtitle('');
                    if (rejected) {
                        if (onRejected) onRejected(audio.error?.code || null);
                        else {
                            const status = document.getElementById('viewerQuoteStatus');
                            if (status) {
                                status.hidden = false;
                                status.textContent = `Voice playback failed for this local audio file (${audio.error?.code || 'play rejected'}).`;
                            }
                        }
                    }
                };

                audio.addEventListener('playing', () => {
                    if (transcript && this.currentAudio === audio) this.renderSubtitle(transcript);
                });
                audio.addEventListener('timeupdate', () => {
                    if (this.currentAudio !== audio) return;
                    if (activeCard && audio.duration > 0) {
                        const bar = activeCard.querySelector('.quote-progress');
                        if (bar) bar.style.width = `${Math.min(100, (audio.currentTime / audio.duration) * 100)}%`;
                    }
                });
                audio.addEventListener('ended', () => finish());
                audio.addEventListener('error', () => finish(true));

                try {
                    const playResult = audio.play();
                    if (playResult && typeof playResult.catch === 'function') {
                        playResult.catch(() => finish(true));
                    }
                } catch (_) {
                    finish(true);
                }
                return audio;
            },

        playLocalVoice(cue, button) {
                const relative = cue && cue.file;
                if (!this.localVoiceMetadata || typeof relative !== 'string' ||
                    !/^sounds\/[a-z0-9_-]+\/[a-z0-9_-]+\.wav$/i.test(relative) ||
                    relative !== `sounds/${cue.bank}/${cue.cue}.wav`) {
                    return;
                }
                const source = `./assets/${this.currentCharFolder}/${relative}`;
                const status = document.getElementById('localVoiceStatus');
                if (status) {
                    const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
                    status.textContent = `${this.localVoiceMetadata.cues.length} WAV clips · ${mappings.confirmed} confirmed, ${mappings.derived} inferred`;
                }
                this.playAudioSource(source, button, () => {
                    if (status) status.textContent = 'Playback failed. Check Edge audio permissions and try again.';
                });
            },

        playNapoliActionVoice(action, activeCard = null) {
                const name = typeof action === 'string' ? action.toLowerCase() : '';
                if (!this.localVoiceMode || !name || /^idle\d*$/.test(name) || name === 'effect') return;

                const mapping = window.NapoliVoiceMap?.resolve(name, this.localVoiceMetadata);
                if (!mapping || this.voiceVolume <= 0) {
                    this.stopCurrentAudio();
                    this.clearQuotePlayback();
                    return;
                }

                const card = activeCard || Array.from(document.querySelectorAll('.quote-card[data-motion]'))
                    .find(item => item.dataset.motion === name) || null;
                this.playLocalVoice(mapping.cue, card);
            },

        playActionVoice(name, activeCard = null) {
                if (this.localVoiceMode) return this.playNapoliActionVoice(name, activeCard);
                const base = name.replace(/_ex$/, '');
                if (!base || /^(idle\d*|effect)$/.test(base)) return;

                const oath = name.endsWith('_ex') || document.getElementById('oathModeCheckbox')?.checked;
                const cue = (oath && this.voiceIndex[base + '_ex']) || this.voiceIndex[base];
                // Package-index routing stays first, with the Static catalog as a local fallback when that cue is absent.
                const staticVoice = typeof cue === 'string' && /^[a-z0-9_-]+$/i.test(cue)
                    ? null
                    : this.staticVoiceForAction?.(oath ? base + '_ex' : base) || this.staticVoiceForAction?.(base);
                if (this.voiceVolume <= 0 || (!staticVoice && (typeof cue !== 'string' || !/^[a-z0-9_-]+$/i.test(cue)))) {
                    this.stopCurrentAudio();
                    this.clearQuotePlayback();
                    return;
                }
                const card = activeCard || document.querySelector(`.quote-card[data-motion="${base}"]`);
                const folder = String(this.currentCharFolder || '');
                const source = staticVoice ? './' + staticVoice.audioPath : `./assets/${folder}/sounds/${cue}.ogg`;
                this.playAudioSource(source, card, () => {
                    const status = document.getElementById('viewerQuoteStatus');
                    if (status) {
                        status.hidden = false;
                        status.textContent = 'This local Japanese voice file could not be played.';
                    }
                }, staticVoice?.text || '', staticVoice ? {
                    shipId: String(this.currentViewerShipId || ''),
                    skinId: String(staticVoice.sourceSkinId || this.currentUnifiedSkinId || ''),
                    mode: 'static-voice',
                } : null);
            },

        staticVoiceForAction(action) {
                const shipId = String(this.currentViewerShipId || '');
                const skinId = String(this.currentUnifiedSkinId || '');
                const ship = this.staticSkinCatalog?.find(item => String(item.shipId) === shipId);
                const skin = ship?.skins?.find(item => String(item.skinId) === skinId);
                if (!ship || !skin) return null;
                const base = ship.skins?.find(item => item.isDefault === true);
                const ownVoices = (skin.voices || []).filter(voice => voice.key === action)
                    .map(voice => ({ ...voice, sourceSkinId: skin.skinId }));
                const inheritedVoices = base && base !== skin
                    ? (base.voices || []).filter(voice => voice.key === action)
                        .map(voice => ({ ...voice, sourceSkinId: base.skinId }))
                    : [];
                return [...ownVoices, ...inheritedVoices].find(voice => voice.available === true &&
                    typeof voice.audioPath === 'string' && /^assets\/static-skins\/audio\/(?:[\w-]+\/)*[\w-]+\.(?:ogg|wav)$/i.test(voice.audioPath)) || null;
            }
    });
}
