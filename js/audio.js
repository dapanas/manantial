// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Sound: the map's music and the sound effects of the client data, as the Mana client plays them (sound.cpp).
//
// - Music: the file the map names in its "music" property, from the data's music/ folder, looped. On a map
//   change to other music the old one fades out in 1 s and the new one starts (Sound::fadeOutAndPlayMusic); a
//   map without music fades it out.
// - Effects: files of the data's sfx/ folder. A sound of a being somewhere on the map is quieter the farther it
//   is from the local player, as in Sound::playSfx: one step of 128 less for every 4 pixels, silent at 480
//   pixels (15 tiles); one that has no place (the sound of an effect) plays at 120 of 128.
// - Browsers keep a page silent until the person touches it or presses a key: nothing is loaded or played
//   before that (unlock()). The page hidden (another tab, a locked phone) pauses everything.
// - A sound asked for again and again does not pile up: the same file starts at most once every 80 ms and
//   plays at most 3 times at once, and no more than 16 sounds play together (the Mana client's 16 channels).
//
// The data's sounds are Ogg Vorbis, which Safari plays only from Safari 18.4 (iOS, iPadOS and macOS 15.4, March
// 2025); before that, and in any other browser without it, the client stays silent unless the game has a sound
// fallback: the same files in another format (game.json "soundFallback": "m4a" or "mp3"), served beside them.
// Which one to ask for is decided by asking the browser, never by its name: canPlayType() for each format, and
// then the decoding itself. A browser that says it can play Ogg Vorbis but fails to decode a sound that arrived
// asks for that sound in the fallback (if it says it can play that); one file that does not decode may just be
// a bad file, so only a second, different one that fails too switches the session to the fallback for good.

const HEARING_PIXELS = 480;      // 120 steps of 4 pixels
const EFFECT_LEVEL = 120 / 128;  // an effect at full volume, as the Mana client plays it
const MUSIC_FADE_MS = 1000;
const SAME_SOUND_GAP_MS = 80;
const SAME_SOUND_AT_ONCE = 3;
const VOICES = 16;
const PLAYED_KEPT = 30;          // the last sounds played, for the test API
const UNDECODED_TO_SWITCH = 2;   // different Ogg files that must fail to decode before the session switches

export const DEFAULT_VOLUMES = { music: 50, effects: 80, on: true };

// The client's tones (tone()): [frequency in Hz, seconds] per note, each well under a second in all.
const TONES = {
  buy: [[880, 0.06], [1320, 0.09]],                 // up a fifth: something came into the bag
  sell: [[1320, 0.05], [1760, 0.05], [2093, 0.08]],  // a coin's ring, higher: coins came in
  refused: [[247, 0.08], [185, 0.14]],               // down: it did not go
};
const TONE_LEVEL = 0.25;

export class Sound {
  /**
   * dataUrl: where the data folders are served ("data/"); fallback: an extension to ask for instead of .ogg
   * where the browser cannot play Ogg Vorbis, or null.
   */
  constructor({ dataUrl = 'data/', fallback = null } = {}) {
    this.dataUrl = dataUrl;
    const probe = typeof Audio === 'function' ? new Audio() : null;
    this.ogg = !!probe && probe.canPlayType('audio/ogg; codecs="vorbis"') !== '';
    const kinds = { m4a: 'audio/mp4; codecs="mp4a.40.2"', mp3: 'audio/mpeg' };
    // The sound fallback, if this browser says it can play it (playable); asked for instead of .ogg (fallback,
    // the one in use) when the browser cannot play Ogg Vorbis, or once it failed to decode one.
    this.playableFallback = fallback && kinds[fallback] && probe && probe.canPlayType(kinds[fallback]) !== '' ? fallback : null;
    this.fallback = this.ogg ? null : this.playableFallback;
    this.supported = this.ogg || !!this.playableFallback;
    this.volumes = { ...DEFAULT_VOLUMES };
    this.context = null;         // created on the first gesture
    this.effectsGain = null;
    this.musicGain = null;
    this.buffers = new Map();    // file -> promise of an AudioBuffer, or of null if it cannot be had
    this.undecoded = new Set();  // Ogg files that arrived and did not decode
    this.voices = [];            // sounds playing: {file, source, ends}
    this.lastStart = new Map();  // file -> when it last started
    this.played = [];            // the last sounds played: {file, volume, at}
    this.music = { file: null, element: null, node: null, error: null };
    this.hidden = false;
  }

  get unlocked() { return !!this.context; }

  /** The first touch or key of the page: the browser lets it sound from now on. */
  unlock() {
    if (this.context || !this.supported) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) { this.supported = false; return; }
    try {
      this.context = new Context();
    } catch {
      this.supported = false;
      return;
    }
    this.effectsGain = this.context.createGain();
    this.effectsGain.connect(this.context.destination);
    this.musicGain = this.context.createGain();
    this.musicGain.connect(this.context.destination);
    this._applyVolumes();
    // iOS opens the sound only for something started inside the gesture: an instant of silence.
    const silence = this.context.createBufferSource();
    silence.buffer = this.context.createBuffer(1, 1, 22050);
    silence.connect(this.context.destination);
    silence.start(0);
    if (this.context.state === 'suspended' && !this.hidden) this.context.resume().catch(() => {});
    if (this.music.file) this._startMusic(this.music.file);
  }

  /** {music, effects}: 0 to 100; on: false silences everything. */
  setVolumes(volumes) {
    this.volumes = { ...this.volumes, ...volumes };
    this._applyVolumes();
  }

  _applyVolumes() {
    if (!this.context) return;
    const now = this.context.currentTime;
    const level = (n) => (this.volumes.on ? Math.max(0, Math.min(100, n)) / 100 : 0);
    this.effectsGain.gain.setTargetAtTime(level(this.volumes.effects), now, 0.02);
    if (!this.music.fading) this.musicGain.gain.setTargetAtTime(level(this.volumes.music), now, 0.02);
    if (this.music.element) this.music.element.muted = !this.volumes.on || !this.volumes.music;
  }

  /** Another data folder (the server chosen has one of its own): what was read from the previous one is dropped. */
  useData(dataUrl) {
    if (dataUrl === this.dataUrl) return;
    this.dataUrl = dataUrl;
    this.buffers.clear();
    this.undecoded.clear();
  }

  /** Address of a file of the data; format: the extension to ask for instead of .ogg (default: the one in use). */
  _url(folder, file, format = this.fallback) {
    const path = file.startsWith(`${folder}/`) ? file : `${folder}/${file}`;
    return this.dataUrl + (format ? path.replace(/\.ogg$/i, `.${format}`) : path);
  }

  /** The page hidden or shown again: everything pauses and goes on. */
  setHidden(hidden) {
    this.hidden = hidden;
    if (!this.context) return;
    if (hidden) {
      this.context.suspend().catch(() => {});
      if (this.music.element) this.music.element.pause();
    } else {
      this.context.resume().catch(() => {});
      if (this.music.element && this.music.file) this.music.element.play().catch(() => {});
    }
  }

  // --- music -------------------------------------------------------------------------------------------

  /** The music of the map entered: a file of the music folder, or null for none. The same music goes on. */
  playMusic(file) {
    file = file || null;
    if (file === this.music.file) return;
    this.music.file = file;
    this.music.error = null;
    if (!this.context) return;            // it starts on unlock()
    const old = this.music.element;
    if (old) {
      // A fade of 1 s, then the new music.
      const gain = this.musicGain.gain;
      const now = this.context.currentTime;
      this.music.fading = true;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0, now + MUSIC_FADE_MS / 1000);
      const wanted = file;
      setTimeout(() => {
        old.pause();
        if (this.music.node) this.music.node.disconnect();
        if (this.music.element === old) { this.music.element = null; this.music.node = null; }
        this.music.fading = false;
        this._applyVolumes();
        if (wanted && wanted === this.music.file) this._startMusic(wanted);
      }, MUSIC_FADE_MS);
    } else if (file) {
      this._startMusic(file);
    }
  }

  _startMusic(file) {
    if (this.music.element || !this.context) return;
    const element = new Audio();
    element.loop = true;
    element.preload = 'auto';
    element.crossOrigin = 'anonymous';
    element.src = this._url('music', file);
    element.muted = !this.volumes.on || !this.volumes.music;
    element.addEventListener('error', () => { if (this.music.element === element) this.music.error = 'not available'; });
    // Through the context, so the volume works also where a media element's own volume cannot be set (iOS).
    try {
      this.music.node = this.context.createMediaElementSource(element);
      this.music.node.connect(this.musicGain);
    } catch { this.music.node = null; }
    this.music.element = element;
    if (!this.hidden) element.play().catch(() => {});
  }

  // --- effects -----------------------------------------------------------------------------------------

  _buffer(file) {
    if (!this.buffers.has(file)) this.buffers.set(file, this._load(file, this.fallback));
    return this.buffers.get(file);
  }

  /** Fetches and decodes a sound effect in a format (null: the data's own, Ogg); null if it cannot be had. */
  async _load(file, format) {
    let arrived = false;
    const buffer = await fetch(this._url('sfx', file, format))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((bytes) => {
        arrived = !!bytes;
        if (!bytes) return null;
        // Callbacks for the Safari of before the promise; the promise is caught too, or a sound that does not
        // decode is an uncaught error besides.
        return new Promise((resolve) => {
          const decoding = this.context.decodeAudioData(bytes, resolve, () => resolve(null));
          if (decoding && typeof decoding.catch === 'function') decoding.catch(() => resolve(null));
        });
      })
      .catch(() => null);
    if (buffer || !arrived || format || !this.playableFallback) return buffer;
    // The browser said it plays Ogg Vorbis but could not decode this one: this sound in the fallback, and the
    // whole session once a second, different file failed too.
    this.undecoded.add(file);
    if (this.undecoded.size >= UNDECODED_TO_SWITCH) this._switchToFallback();
    return this._load(file, this.playableFallback);
  }

  _switchToFallback() {
    if (this.fallback) return;
    this.fallback = this.playableFallback;
    // Music that could not start (it plays through a media element, whose error does not tell a missing file
    // from one it cannot play) is asked for again.
    if (this.music.error && this.music.file && this.music.element) {
      const file = this.music.file;
      this.music.element.pause();
      if (this.music.node) this.music.node.disconnect();
      this.music.element = null;
      this.music.node = null;
      this.music.error = null;
      this._startMusic(file);
    }
  }

  /**
   * Plays a file of the sfx folder. at: where it sounds, in map pixels, and listener: where the local player is;
   * without them it plays at full volume. Returns nothing; what was played is in state().played.
   */
  play(file, at = null, listener = null) {
    if (!file || !this.context || this.hidden) return;
    let volume = EFFECT_LEVEL;
    if (at && listener) {
      const distance = Math.max(Math.abs(at.x - listener.x), Math.abs(at.y - listener.y));
      volume = (120 - Math.min(120, Math.floor(distance / 4))) / 128;
      if (volume <= 0) return;
    }
    const now = performance.now();
    if (now - (this.lastStart.get(file) ?? -Infinity) < SAME_SOUND_GAP_MS) return;
    this.voices = this.voices.filter((v) => v.ends > now);
    if (this.voices.filter((v) => v.file === file).length >= SAME_SOUND_AT_ONCE) return;
    if (this.voices.length >= VOICES) return;
    this.lastStart.set(file, now);
    const voice = { file, source: null, ends: now + 10000 };     // until its length is known
    this.voices.push(voice);
    this._buffer(file).then((buffer) => {
      if (!buffer || this.hidden) { voice.ends = 0; return; }
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      const gain = this.context.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(this.effectsGain);
      source.start();
      voice.source = source;
      voice.ends = performance.now() + buffer.duration * 1000;
      source.onended = () => { voice.ends = 0; gain.disconnect(); };
      this.played.push({ file, volume: Math.round(volume * 1000) / 1000, at: Math.round(performance.now()) });
      if (this.played.length > PLAYED_KEPT) this.played.shift();
    });
  }

  /**
   * Plays one of the client's own tones: a few short square notes made here, not a file of the client data, at
   * the volume of the sound effects (none with the sound off). Recorded in state().played as `tone:<name>`.
   */
  tone(name) {
    const notes = TONES[name];
    if (!notes || !this.context || this.hidden || !this.volumes.on || !this.volumes.effects) return;
    let at = this.context.currentTime + 0.01;
    for (const [frequency, seconds] of notes) {
      const oscillator = this.context.createOscillator();
      oscillator.type = 'square';
      oscillator.frequency.value = frequency;
      const gain = this.context.createGain();
      // A square wave is loud: a quarter of the effects' level, and a short fall so the note does not click.
      gain.gain.setValueAtTime(TONE_LEVEL, at);
      gain.gain.setTargetAtTime(0, at + seconds * 0.6, seconds * 0.25);
      oscillator.connect(gain);
      gain.connect(this.effectsGain);
      oscillator.start(at);
      oscillator.stop(at + seconds);
      oscillator.onended = () => gain.disconnect();
      at += seconds;
    }
    this.played.push({ file: `tone:${name}`, volume: TONE_LEVEL, at: Math.round(performance.now()) });
    if (this.played.length > PLAYED_KEPT) this.played.shift();
  }

  /** For the test API. */
  state() {
    const element = this.music.element;
    return {
      supported: this.supported, format: this.fallback || (this.ogg ? 'ogg' : null), playableFallback: this.playableFallback,
      unlocked: this.unlocked,
      running: !!this.context && this.context.state === 'running', hidden: this.hidden,
      volumes: { ...this.volumes },
      music: this.music.file, musicPlaying: !!element && !element.paused && element.currentTime > 0,
      musicError: this.music.error,
      playing: this.voices.filter((v) => v.ends > performance.now()).map((v) => v.file),
      played: this.played.slice(),
    };
  }
}
