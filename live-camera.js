export function createLiveCamera({ video, canOpen, useNative, onChange, onMessage, onFallback }) {
  let stream;
  let generation = 0;
  let opening = false;

  function stateChanged() {
    video.classList.toggle('hidden', !stream);
    onChange();
  }

  function stop() {
    if (!stream && !opening) return;
    generation++;
    opening = false;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    onMessage('');
    stateChanged();
  }

  async function open() {
    if (stream || opening || !canOpen()) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      useNative();
      return;
    }

    const requestId = ++generation;
    opening = true;
    onMessage('Đang mở camera…');
    stateChanged();
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      if (requestId !== generation || !canOpen() || document.visibilityState !== 'visible') {
        opened.getTracks().forEach(track => track.stop());
        if (requestId === generation) stop();
        return;
      }
      stream = opened;
      video.srcObject = stream;
      stateChanged();
      await video.play();
      if (requestId === generation) onMessage('');
    } catch {
      if (requestId !== generation) return;
      stop();
      onFallback();
      onMessage('Chưa mở được camera trực tiếp. Bạn có thể mở camera máy hoặc chọn ảnh.');
    } finally {
      if (requestId === generation) {
        opening = false;
        stateChanged();
      }
    }
  }

  video.addEventListener('loadedmetadata', stateChanged);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') stop();
  });
  window.addEventListener('pagehide', stop);
  return {
    open,
    stop,
    get live() { return Boolean(stream); },
    get busy() { return opening || Boolean(stream); },
    get ready() { return Boolean(stream && video.videoWidth && video.videoHeight); },
  };
}

export function snapCameraPhoto(video) {
  const scale = Math.min(1, 1080 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Chưa chụp được ảnh. Bạn thử lại nhé.'));
    }, 'image/jpeg', 0.88);
  });
}
