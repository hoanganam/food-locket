export function createLiveCamera({
  video, switchButton, canOpen, useNative, onChange, onMessage, onFallback,
}) {
  let stream;
  let generation = 0;
  let opening = false;
  let facing = 'environment';

  function isReady() {
    return Boolean(!opening && stream && video.videoWidth && video.videoHeight);
  }

  function stateChanged() {
    video.classList.toggle('hidden', !stream);
    switchButton.disabled = !isReady();
    switchButton.setAttribute('aria-label', facing === 'user' ? 'Đổi sang camera sau' : 'Đổi sang camera trước');
    onChange();
  }

  function releaseStream() {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
  }

  function stop() {
    if (!stream && !opening) return;
    generation++;
    opening = false;
    releaseStream();
    onMessage('');
    stateChanged();
  }

  async function connect(requestId, mode, { exact = false, deviceId, previousId } = {}) {
    const resolution = { width: { ideal: 1280 }, height: { ideal: 960 } };
    const source = deviceId ? { deviceId: { exact: deviceId } }
      : { facingMode: exact ? { exact: mode } : { ideal: mode } };
    const opened = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { ...source, ...resolution },
    });
    if (requestId !== generation || !canOpen() || document.visibilityState !== 'visible') {
      opened.getTracks().forEach(track => track.stop());
      if (requestId === generation) stop();
      return false;
    }

    const settings = opened.getVideoTracks()[0]?.getSettings() || {};
    const incorrectCamera = settings.facingMode
      ? settings.facingMode !== mode
      : previousId && settings.deviceId === previousId;
    if (exact && incorrectCamera) {
      opened.getTracks().forEach(track => track.stop());
      throw new Error('Requested camera unavailable');
    }

    stream = opened;
    video.srcObject = stream;
    stateChanged();
    await video.play();
    if (requestId !== generation) return false;
    facing = ['user', 'environment'].includes(settings.facingMode) ? settings.facingMode : mode;
    return true;
  }

  async function start(mode, previous = null) {
    const requestId = ++generation;
    opening = true;
    // Release the old track before requesting the other lens.
    releaseStream();
    onMessage(previous ? 'Đang đổi camera…' : 'Đang mở camera…');
    stateChanged();
    try {
      const started = await connect(requestId, mode, {
        exact: Boolean(previous),
        previousId: previous?.deviceId,
      });
      if (started) onMessage('');
    } catch {
      if (requestId !== generation) return;
      releaseStream();
      if (previous) {
        try {
          if (await connect(requestId, previous.mode, { deviceId: previous.deviceId })) {
            onMessage('Không đổi được camera. Bạn có thể chụp bằng camera hiện tại.');
          }
          return;
        } catch {
          if (requestId !== generation) return;
        }
      }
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

  function open({ automatic = false } = {}) {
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

    return start(automatic ? 'environment' : facing);
  }

  switchButton.addEventListener('click', () => {
    if (!isReady() || !canOpen()) return;
    const settings = stream.getVideoTracks()[0]?.getSettings() || {};
    start(facing === 'user' ? 'environment' : 'user', { mode: facing, deviceId: settings.deviceId });
  });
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
    get ready() { return isReady(); },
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
