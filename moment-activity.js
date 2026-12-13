export function createMomentActivity({ viewer, request, getName }) {
  const select = name => viewer.querySelector('[data-moment-' + name + ']');
  const like = select('like');
  const toggle = select('comments-toggle');
  const panel = select('comments');
  const close = select('comments-close');
  const stage = select('view-gesture');
  const list = select('comments-list');
  const input = select('comment-input');
  const send = select('comment-send');
  const activityMessage = select('activity-message');
  const commentMessage = select('comments-message');
  let current;

  function renderControls() {
    const data = current?.data;
    like.disabled = !current || current.expired || current.loading || current.writing;
    like.setAttribute('aria-pressed', String(Boolean(data?.liked)));
    select('like-label').textContent = data?.likeCount ? 'Thả tim · ' + data.likeCount : 'Thả tim';
    select('comments-label').textContent = data?.comments.length
      ? 'Bình luận · ' + data.comments.length : 'Bình luận';
    input.disabled = !current || current.expired || current.writing;
    send.disabled = input.disabled || current.loading || !input.value.trim();
  }

  function showComments(open, restoreFocus = true) {
    panel.hidden = !open;
    stage.inert = open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) close.focus();
    else if (restoreFocus) toggle.focus();
  }

  function reset(id) {
    current = id ? { id } : null;
    showComments(false, !panel.hidden && viewer.open);
    list.replaceChildren();
    input.value = '';
    activityMessage.textContent = '';
    commentMessage.textContent = '';
    renderControls();
    if (current) load(current);
  }

  function applyData(state, data) {
    const previous = state.data?.comments;
    state.data = data;
    if (previous?.length === data.comments.length && previous.at(-1)?.id === data.comments.at(-1)?.id) return;
    list.replaceChildren(...data.comments.map(comment => {
      const row = document.createElement('li');
      const name = document.createElement('strong');
      const text = document.createElement('p');
      name.textContent = comment.name;
      text.textContent = comment.text;
      row.append(name, text);
      return row;
    }));
  }

  async function exchange(state, action, data) {
    const options = data ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    } : {};
    const response = await request('/' + state.id + '/' + action, options);
    if (response.status === 404) {
      state.expired = true;
      throw new Error('Tin này đã hết hạn.');
    }
    if (response.status === 429) throw new Error('Tin này đã đạt giới hạn bình luận.');
    if (!response.ok) throw new Error();
    return response.json();
  }

  async function load(state) {
    if (!state || state.expired || state.loading || state.writing) return;
    state.loading = true;
    if (!state.data) commentMessage.textContent = 'Đang tải bình luận…';
    activityMessage.textContent = '';
    renderControls();
    try {
      const data = await exchange(state, 'activity');
      if (current !== state) return;
      applyData(state, data);
      commentMessage.textContent = data.comments.length ? '' : 'Chưa có bình luận.';
    } catch (error) {
      if (current !== state) return;
      const message = state.expired ? error.message : 'Chưa tải được tương tác. Bạn thử lại nhé.';
      activityMessage.textContent = message;
      commentMessage.textContent = message;
    } finally {
      state.loading = false;
      if (current === state) renderControls();
    }
  }

  async function write(state, action, value) {
    if (!state || state.expired || state.writing || state.loading) return;
    const commenting = action === 'comments';
    const message = commenting ? commentMessage : activityMessage;
    state.writing = true;
    message.textContent = '';
    renderControls();
    try {
      const data = await exchange(state, action, value);
      if (current !== state) return;
      applyData(state, data);
      if (commenting) {
        state.draft = null;
        input.value = '';
        if (!panel.hidden) list.scrollTop = list.scrollHeight;
      }
      commentMessage.textContent = data.comments.length ? '' : 'Chưa có bình luận.';
    } catch (error) {
      if (current !== state) return;
      const fallback = commenting ? 'Chưa gửi được bình luận. Bạn thử lại nhé.'
        : 'Chưa cập nhật được lượt tim. Bạn thử lại nhé.';
      message.textContent = error instanceof TypeError || error.name === 'AbortError'
        ? fallback : error.message || fallback;
    } finally {
      state.writing = false;
      if (current === state) {
        renderControls();
        if (commenting && !panel.hidden && !state.expired) input.focus();
      }
    }
  }

  like.addEventListener('click', async () => {
    const state = current;
    if (!state?.data) await load(state);
    if (state?.data && current === state) write(state, 'like', { liked: !state.data.liked });
  });
  toggle.addEventListener('click', () => {
    const open = panel.hidden;
    showComments(open);
    if (open) load(current);
  });
  close.addEventListener('click', () => showComments(false));
  input.addEventListener('input', renderControls);
  select('comments-form').addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!current || !text || current.loading || current.expired || current.writing) return;
    if (current.draft?.text !== text) {
      current.draft = {
        id: crypto.randomUUID(),
        name: getName()?.trim().slice(0, 40) || 'Bạn Food Locket',
        text,
      };
    }
    write(current, 'comments', current.draft);
  });

  return {
    show(id) { if (current?.id !== id) reset(id); },
    reset() { reset(); },
    get commentsOpen() { return !panel.hidden; },
    closeComments() { showComments(false); },
  };
}
