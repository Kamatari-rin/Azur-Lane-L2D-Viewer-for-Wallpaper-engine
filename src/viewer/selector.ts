// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
import { preferences } from './preferences.js';
import { QUOTE_BUTTONS, charData, backgroundData } from './foundation.js';

export function installSelectorMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
        filterCharacterListForCurrentShip() {
                const current = this.dockCatalog.find(item => item.folder === this.currentCharFolder);
                const allowed = new Set(current
                    ? window.DockCatalog.skinsForShip(this.dockCatalog, current.shipId).map(item => item.folder)
                    : []);
                this.selectCharacter?.querySelectorAll('.skin-card-wrap').forEach(wrap => {
                    const folder = wrap.querySelector('input[name="selectedCharacter"]')?.value;
                    wrap.style.display = allowed.has(folder) ? 'flex' : 'none';
                });
                const alphaBar = document.getElementById('alphaFilterBar');
                if (alphaBar) alphaBar.hidden = true;
            },

        buildCharacterList() {
                if (!this.selectCharacter || typeof charData === 'undefined') return;
                this.selectCharacter.innerHTML = '';

                let favs = [];
                try {
                    favs = JSON.parse(preferences.getItem('favoriteSkins') || '[]');
                } catch (_) {
                    favs = [];
                }

                const bgSet = new Set(
                    (typeof backgroundData !== 'undefined' ? backgroundData : [])
                        .map(fn => fn.replace(/\.(png|jpg|jpeg|webp)$/i, '').toLowerCase())
                );

                Object.entries(charData).forEach(([displayName, folder]) => {
                    const parts = displayName.split(' - ');
                    const shipName = parts[0] || displayName;
                    const skinName = parts.slice(1).join(' - ') || 'Default';

                    const wrap = document.createElement('div');
                    wrap.className = 'skin-card-wrap';
                    wrap.dataset.ship = shipName.toLowerCase();
                    wrap.dataset.search = displayName.toLowerCase();

                    const header = document.createElement('div');
                    header.className = 'skin-ship-header';
                    header.textContent = shipName;

                    const card = document.createElement('label');
                    card.className = 'skin-card';
                    if (folder === this.currentCharFolder) card.classList.add('selected');

                    const radio = document.createElement('input');
                    radio.type = 'radio';
                    radio.name = 'selectedCharacter';
                    radio.value = folder;
                    radio.checked = (folder === this.currentCharFolder);

                    const thumbBox = document.createElement('div');
                    thumbBox.className = 'skin-thumb-box';

                    const badges = document.createElement('div');
                    badges.className = 'skin-badges';
                    badges.innerHTML = `<span class="skin-badge">L2D</span>` +
                        (bgSet.has(folder.toLowerCase()) ? `<span class="skin-badge">BG</span>` : '');

                    const favBtn = document.createElement('button');
                    favBtn.type = 'button';
                    favBtn.className = 'skin-fav-btn' + (favs.includes(folder) ? ' active' : '');
                    favBtn.textContent = favs.includes(folder) ? '★' : '☆';
                    favBtn.addEventListener('click', (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        const idx = favs.indexOf(folder);
                        if (idx >= 0) {
                            favs.splice(idx, 1);
                        } else {
                            favs.push(folder);
                        }
                        preferences.setItem('favoriteSkins', JSON.stringify(favs));
                        favBtn.classList.toggle('active', idx < 0);
                        favBtn.textContent = idx < 0 ? '★' : '☆';
                    });

                    const img = document.createElement('img');
                    img.alt = displayName;
                    img.loading = 'lazy';
                    const candidates = [
                        `./assets/${folder}/icon.png`,
                        `./assets/${folder}/icon.webp`,
                        `./assets/${folder}/icon.jpg`,
                        `./assets/${folder}/icon.jpeg`,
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

                    const title = document.createElement('div');
                    title.className = 'skin-title';
                    title.textContent = skinName;

                    card.appendChild(radio);
                    card.appendChild(thumbBox);
                    card.appendChild(title);
                    wrap.appendChild(header);
                    wrap.appendChild(card);
                    this.selectCharacter.appendChild(wrap);
                });

                this.selectCharacter.addEventListener('change', (e) => {
                    if (e.target.name !== 'selectedCharacter') return;
                    this.selectCharacter.querySelectorAll('.skin-card').forEach(c => c.classList.remove('selected'));
                    const activeCard = e.target.closest('.skin-card');
                    if (activeCard) activeCard.classList.add('selected');
                    this.loadCharacter(e.target.value);
                    const modal = document.getElementById('charModal');
                    if (modal) modal.classList.remove('open');
                });
            },

        async buildQuotesGrid() {
                const grid = document.getElementById('quotesGrid');
                if (!grid) return;
                grid.innerHTML = '';

                if (this.currentStaticSkin) {
                    const quoteStatus = document.getElementById('viewerQuoteStatus');
                    if (quoteStatus) quoteStatus.hidden = true;
                    const session = this.voiceSession;
                    const skin = this.currentStaticSkin;
                    const candidates = skin.voices || [];
                    const checked = await Promise.all(candidates.map(async voice => {
                        if (!voice.available || !/^assets\/static-skins\/audio\/(?:[\w-]+\/)*[\w-]+\.(?:ogg|wav)$/.test(voice.audioPath)) return null;
                        try {
                            const response = await fetch('./' + voice.audioPath, { method: 'HEAD', cache: 'no-store' });
                            return response.ok && response.headers.get('Content-Length') !== '0' ? voice : null;
                        } catch (_) { return null; }
                    }));
                    if (session !== this.voiceSession || skin !== this.currentStaticSkin) return;
                    const voices = checked.filter(Boolean);
                    if (quoteStatus && voices.length < candidates.length) {
                        quoteStatus.hidden = false;
                        quoteStatus.textContent = 'Some local Japanese voices are unavailable.';
                    }
                    for (const voice of voices) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = voice.specific ? 'quote-card skin-specific' : 'quote-card';
                        button.dataset.voice = voice.key;
                        const label = document.createElement('span');
                        const action = QUOTE_BUTTONS.find(item => item.motion === voice.key);
                        label.textContent = action?.label || voice.key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
                        const progress = document.createElement('div');
                        progress.className = 'quote-progress';
                        button.append(label, progress);
                        button.addEventListener('click', () => {
                            if (session !== this.voiceSession) return;
                            this.playAudioSource('./' + voice.audioPath, button, () => {
                                quoteStatus.hidden = false;
                                quoteStatus.textContent = 'This Japanese voice file could not be played locally.';
                            }, voice.text, { shipId: String(this.currentStaticShipId || ''), skinId: String(voice.sourceSkinId || skin.skinId || ''), mode: 'static' });
                        });
                        grid.appendChild(button);
                    }
                    const heading = document.querySelector('.quotes-header .sec-title');
                    if (heading) heading.textContent = 'Quotes';
                    const legend = document.querySelector('.quotes-legend');
                    if (legend) legend.hidden = false;
                    const localHeading = document.querySelector('.local-voice-heading');
                    if (localHeading) localHeading.hidden = true;
                    const localGrid = document.getElementById('localVoiceGrid');
                    if (localGrid) localGrid.hidden = true;
                    if (!voices.length) {
                        const empty = document.createElement('p');
                        empty.textContent = 'No prepared Japanese voice data for this skin.';
                        grid.appendChild(empty);
                    }
                    return;
                }

                const heading = document.querySelector('.quotes-header .sec-title');
                if (heading) heading.textContent = 'Quotes';
                const quoteStatus = document.getElementById('viewerQuoteStatus');
                if (quoteStatus) quoteStatus.hidden = true;
                const legend = document.querySelector('.quotes-legend');
                if (legend) legend.hidden = false;
                const localHeading = document.querySelector('.local-voice-heading');
                if (localHeading) localHeading.hidden = !this.localVoiceMode;

                const defs = (this.model && this.model.internalModel && this.model.internalModel.motionManager.definitions) || {};
                const motionKeys = Object.keys(defs).map(k => k.toLowerCase());

                QUOTE_BUTTONS.forEach(item => {
                    const btn = document.createElement('button');
                    btn.className = 'quote-card';
                    btn.dataset.motion = item.motion.toLowerCase();

                    // Prüfen, ob eine Skin-spezifische Motion für diesen Quote im Modell existiert
                    const mLow = item.motion.toLowerCase();
                    const isSkinSpecific = motionKeys.includes(mLow) || motionKeys.includes(mLow + '_ex') ||
                        (mLow === 'get' && motionKeys.includes('unlock'));
                    if (isSkinSpecific) {
                        btn.classList.add('skin-specific');
                    }

                    btn.innerHTML = `<span>${item.label}</span><div class="quote-progress"></div>`;
                    btn.addEventListener('click', () => {
                        this.startAnimation(item.motion);
                    });
                    grid.appendChild(btn);
                });
            },

        buildLocalVoiceGrid() {
                const grid = document.getElementById('localVoiceGrid');
                const status = document.getElementById('localVoiceStatus');
                if (!grid) return;
                grid.replaceChildren();

                const cues = this.localVoiceMetadata?.cues;
                const heading = status?.closest('.local-voice-heading');
                const available = this.localVoiceMode && Array.isArray(cues) &&
                    this.localVoiceMetadata?.language === 'ja-JP';
                grid.hidden = !available;
                if (heading) heading.hidden = !available;
                if (!available) {
                    if (status) status.textContent = 'No local Japanese WAV package loaded.';
                    return;
                }

                let playableCount = 0;
                for (const cue of cues) {
                    if (!cue || typeof cue.bank !== 'string' || typeof cue.cue !== 'string' ||
                        cue.file !== `sounds/${cue.bank}/${cue.cue}.wav` ||
                        !/^[a-z0-9_-]+$/i.test(cue.bank) || !/^[a-z0-9_-]+$/i.test(cue.cue)) {
                        continue;
                    }

                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'quote-card local-voice-card';
                    button.dataset.voice = `${cue.bank}/${cue.cue}`;

                    const label = document.createElement('span');
                    label.textContent = cue.cue;
                    const bank = document.createElement('span');
                    bank.className = 'voice-bank';
                    bank.textContent = cue.bank;
                    const progress = document.createElement('div');
                    progress.className = 'quote-progress';
                    button.append(label, bank, progress);
                    button.addEventListener('click', () => this.playLocalVoice(cue, button));
                    grid.appendChild(button);
                    playableCount += 1;
                }

                if (status) {
                    const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
                    status.textContent = playableCount
                        ? `${playableCount} WAV clips · ${mappings.confirmed} confirmed, ${mappings.derived} inferred`
                        : 'No valid local Japanese WAV clips found.';
                }
            }
    });
}
