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

  async function open({ automatic = false } = {}) {
    if (stream || opening || !canOpen()) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      if (automatic) {
        onFallback();
        onMessage('Bạn có thể dùng camera máy hoặc chọn ảnh để tiếp tục.');
      } else {
        useNative();
      }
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

export function makeCameraFrame(video) {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) throw new Error('Camera chưa sẵn sàng. Bạn thử lại nhé.');

  const unit = Math.max(1, Math.floor(Math.min(width / 4, height / 5, 1080 / 5)));
  const cropHeight = Math.min(height, width * 5 / 4);
  const cropWidth = cropHeight * 4 / 5;
  const canvas = document.createElement('canvas');
  canvas.width = unit * 4;
  canvas.height = unit * 5;

  // Match the centered 4:5 crop in the viewfinder.
  canvas.getContext('2d').drawImage(video,
    (width - cropWidth) / 2, (height - cropHeight) / 2, cropWidth, cropHeight,
    0, 0, canvas.width, canvas.height
  );
  return canvas;
}

export function snapCameraPhoto(video) {
  const canvas = makeCameraFrame(video);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Chưa chụp được ảnh. Bạn thử lại nhé.'));
    }, 'image/jpeg', 0.88);
  });
}
