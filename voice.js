// The ears: microphone → noise filter → speech recogniser. Loaded only once voice control is on.
// What the words mean is app.js's business; whether a sound is a voice is voiceGate()'s, in core.js.
import { voiceGate } from './core.js';

const Recogniser = window.SpeechRecognition || window.webkitSpeechRecognition;

// 'device' (words are made here), 'download' (could be, after one download) or 'online' (the
// browser sends the sound to its maker).
export async function voiceSupport(lang) {
  try {
    const a = await Recogniser.available?.({ langs: [lang], processLocally: true });
    if (a === 'available') return 'device';
    if (a === 'downloadable' || a === 'downloading') return 'download';
  } catch { /* an older browser */ }
  return 'online';
}
export const fetchVoice = lang => Recogniser.install({ langs: [lang], processLocally: true }).catch(() => false);

// Can this browser listen to a track we have cleaned, rather than to the bare microphone? One that
// reads the argument refuses a wrong one before it starts; one that ignores it just starts.
function takesTrack() {
  const r = new Recogniser();
  try { r.start({}); r.abort(); return false; } catch (e) { return e instanceof TypeError; }
}

// hear(alternatives, { filtered }) · show({ state, open, level }) · talking(): is the app itself
// making a sound? local: never let the sound leave the device.
export function startVoice({ lang, local, margin, talking, hear, show }) {
  let stream, ctx, track = null, timer, rec = null, dead = false, filtered = false;
  let open = false, was = false, quickEnds = 0, opens = 0, heardAny = false, want = lang, started = 0;

  const dropFilter = () => {
    filtered = false; track = null; open = false;
    stream?.getTracks().forEach(x => x.stop()); stream = null;
    ctx?.close().catch(() => {}); ctx = null;
  };

  async function filter() {
    // Echo cancelling takes out what this device plays, noise suppression what the room hums, and
    // voice isolation does it better where the system has it. Automatic gain is off on purpose:
    // it would turn the music up between words, which is exactly when the gate measures it.
    stream = await navigator.mediaDevices.getUserMedia({ audio:
      { echoCancellation: true, noiseSuppression: true, voiceIsolation: true, autoGainControl: false, channelCount: 1 } });
    if (dead) return dropFilter();
    ctx = new AudioContext();
    await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 800))]);
    if (ctx?.state !== 'running') throw new Error('needs a tap first');
    const node = (type, frequency) => new BiquadFilterNode(ctx, { type, frequency });
    const src = ctx.createMediaStreamSource(stream), rumble = node('highpass', 90);
    // The gate listens to the speech band only, so a bass line or a hiss does not count as loud.
    const ear = new AnalyserNode(ctx, { fftSize: 1024, smoothingTimeConstant: 0 });
    src.connect(node('highpass', 250)).connect(node('lowpass', 3400)).connect(ear);
    // What is passed on runs a quarter of a second late, so the gate is open before the word is.
    const late = new DelayNode(ctx, { delayTime: 0.25 }), gate = new GainNode(ctx, { gain: 0 });
    const out = ctx.createMediaStreamDestination();
    src.connect(rumble).connect(late).connect(gate).connect(out);
    track = out.stream.getAudioTracks()[0];
    filtered = true;
    const step = voiceGate({ margin }), buf = new Float32Array(ear.fftSize);
    let last = performance.now();
    return () => {
      const now = performance.now(), ms = Math.min(100, now - last);
      last = now;
      ear.getFloatTimeDomainData(buf);
      const db = 10 * Math.log10(buf.reduce((s, x) => s + x * x, 0) / buf.length + 1e-9);
      const g = step(db, ms, talking());
      if (g.open !== open) {
        open = g.open;
        gate.gain.setTargetAtTime(open ? 1 : 0, ctx.currentTime, 0.012);
        // A recogniser that took the track but never makes a word of it is not really listening to it.
        if (open && !heardAny && ++opens > 4) { dropFilter(); rec?.abort(); }
      }
      show({ open, level: Math.max(0, Math.min(1, (db + 70) / 55)) });
    };
  }

  function listen() {
    if (dead) return;
    const r = rec = new Recogniser();
    let blocked = '', used = track;
    r.lang = want; r.continuous = true; r.interimResults = false; r.maxAlternatives = 4;
    if (local) r.processLocally = true;
    r.onresult = e => {
      heardAny = true;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) hear([...e.results[i]].map(a => a.transcript), { filtered: !!used });
      }
    };
    r.onerror = e => { if (!['no-speech', 'aborted'].includes(e.error)) blocked = e.error; };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      if (dead) return;
      quickEnds = performance.now() - started < 700 ? quickEnds + 1 : 0;
      if (blocked && blocked !== 'network') {
        // The filtered track may be what it cannot take. Try the bare microphone before giving up.
        if (!used) { stop(); return show({ state: 'blocked' }); }
        dropFilter();
      }
      show({ state: blocked === 'network' ? 'offline' : 'on', filtered });
      setTimeout(listen, blocked === 'network' ? 5000 : quickEnds > 3 ? 3000 : 60);
    };
    started = performance.now();
    try { used ? r.start(used) : r.start(); } catch { dropFilter(); rec = null; setTimeout(listen, 1000); }
  }

  function stop() {
    dead = true;
    clearInterval(timer);
    const r = rec; rec = null;
    try { r?.abort(); } catch { /* already gone */ }
    dropFilter();
  }

  (async () => {
    let tick = null, tapNeeded = false;
    if (takesTrack()) {
      try { tick = await filter(); } catch (e) { tapNeeded = !!stream; dropFilter(); }
    }
    if (dead) return;
    timer = setInterval(() => {
      if (filtered) tick();
      // What the app said is still in the recogniser's ear when it falls silent: start it afresh.
      const now = talking();
      if (was && !now) rec?.abort();
      was = now;
    }, 20);
    show({ state: 'on', filtered, tapNeeded });
    listen();
  })();

  return { stop, speakIn(l) { if (l !== want) { want = l; rec?.abort(); } } };
}
