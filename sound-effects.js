const preferenceKey = 'food_locket_app_sound';

function playTone(context, time, frequency, duration, volume, type = 'sine') {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(volume, time + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
  oscillator.start(time);
  oscillator.stop(time + duration);
}

function playShutter(context, time) {
  const buffer = context.createBuffer(1, Math.round(context.sampleRate * 0.075), context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < channel.length; index++) {
    const elapsed = index / context.sampleRate;
    const firstClick = elapsed < 0.025 ? Math.exp(-elapsed * 135) : 0;
    const secondClick = elapsed > 0.033 ? 0.34 * Math.exp(-(elapsed - 0.033) * 140) : 0;
    channel[index] = (Math.random() * 2 - 1) * (firstClick + secondClick) * 0.18;
  }

  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = 1500;
  filter.Q.value = 0.7;
  source.connect(filter).connect(context.destination);
  source.onended = () => {
    source.disconnect();
    filter.disconnect();
  };
  source.start(time);
}

export function createSoundEffects(button) {
  let enabled = true;
  let context;
  let resumeTask;
  try {
    enabled = localStorage.getItem(preferenceKey) !== 'off';
  } catch {
    // The preference can still be used for the current page.
  }

  function render() {
    button.setAttribute('aria-checked', String(enabled));
    button.querySelector('[data-sound-status]').textContent = enabled ? 'Bật' : 'Tắt';
  }

  function unlock() {
    if (!enabled || document.hidden) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      context ||= new Audio();
      if (context.state !== 'running' && !resumeTask) {
        resumeTask = context.resume().catch(() => {}).finally(() => { resumeTask = null; });
      }
    } catch {
      // Camera, publishing and notifications work independently of audio.
    }
  }

  button.addEventListener('click', () => {
    enabled = !enabled;
    try { localStorage.setItem(preferenceKey, enabled ? 'on' : 'off'); } catch {}
    render();
    if (enabled) unlock();
  });
  const unlockFromInteraction = event => { if (event.isTrusted) unlock(); };
  document.addEventListener('click', unlockFromInteraction, true);
  document.addEventListener('keydown', unlockFromInteraction, true);
  render();

  return {
    async play(effect) {
      if (!enabled || document.hidden || !context) return;
      if (resumeTask) await resumeTask;
      if (!enabled || document.hidden || context.state !== 'running') return;

      const now = context.currentTime + 0.005;
      try {
        if (effect === 'shutter') {
          playShutter(context, now);
        } else if (effect === 'published') {
          playTone(context, now, 523, 0.12, 0.06);
          playTone(context, now + 0.075, 698, 0.18, 0.055);
        } else if (effect === 'comment') {
          playTone(context, now, 660, 0.12, 0.045, 'triangle');
        }
      } catch {
        // Sound failure does not block the action that triggered it.
      }
    },
  };
}
