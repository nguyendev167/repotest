import {
  byId, node, status, api, principleTitle, formatDate, formatSize,
  renderLessonDetail, loadingBlock, emptyBlock, errorBlock,
  ALLOWED_EXTENSIONS, fileExtension, safeHttpsUrl,
} from "/shared.js?v=4";

// Phiên đăng nhập là cookie HttpOnly do máy chủ đặt; trang này không lưu mật khẩu/token ở đâu cả.
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const ROLE_LABEL = { admin: "Quản trị viên", teacher: "Giáo viên" };
const LEVEL_LABEL = { B1: "B1 · Cơ bản", B2: "B2 · Trung cấp", C1: "C1 · Nâng cao" };

const state = {
  user: null,
  principles: [],
  lessons: [],
  editingLessonId: null,
  uploads: [],
  uploadSeq: 0,
  decks: [],
  scenarios: [],
  editingScenarioId: null,
  users: [],
  importCards: [],
  importSkipped: 0,
};

/* ---------- Xác thực ---------- */

class SessionExpired extends Error {}

function sessionExpired() {
  if (!state.user) return;
  abortUploads();
  showLogin("Phiên đã hết hạn. Vui lòng đăng nhập lại.");
}

// Gọi API quản trị: 401 → về màn đăng nhập.
async function adminApi(path, options = {}) {
  try {
    return await api(path, options);
  } catch (error) {
    if (error.status === 401) {
      sessionExpired();
      throw new SessionExpired("Phiên đã hết hạn.");
    }
    throw error;
  }
}

function showLogin(message = "", isError = true) {
  state.user = null;
  byId("dashboard").hidden = true;
  byId("admin-user").hidden = true;
  byId("boot-view").replaceChildren();
  byId("login-view").hidden = false;
  byId("login-password").value = "";
  status("login-message", isError ? message : "");
  status("login-status", isError ? "" : message);
  document.title = "Đăng nhập · Quản trị · NegoLab";
  (byId("login-username").value ? byId("login-password") : byId("login-username")).focus();
}

function loginErrorMessage(error) {
  if (error.status === 401) return "Sai tên đăng nhập hoặc mật khẩu.";
  if (error.status === 429) return "Bạn đã thử sai quá nhiều lần. Vui lòng đợi khoảng một phút rồi thử lại.";
  if (error.status === 503) return error.message || "Máy chủ chưa có tài khoản quản trị.";
  if (error.status === 404) return "Máy chủ chưa hỗ trợ đăng nhập tài khoản. Liên hệ người quản lý hệ thống.";
  return error.message;
}

async function login(event) {
  event.preventDefault();
  const username = byId("login-username").value.trim().toLowerCase();
  const password = byId("login-password").value;
  if (!username || !password) {
    status("login-message", "Nhập tên đăng nhập và mật khẩu.");
    (username ? byId("login-password") : byId("login-username")).focus();
    return;
  }
  const button = byId("login-submit");
  button.disabled = true;
  status("login-message", "");
  status("login-status", "Đang đăng nhập…");
  try {
    const data = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
    byId("login-password").value = "";
    status("login-status", "");
    enterDashboard(data?.user || { username, role: "teacher" });
  } catch (error) {
    status("login-status", "");
    status("login-message", loginErrorMessage(error));
    byId("login-password").select();
    byId("login-password").focus();
  } finally {
    button.disabled = false;
  }
}

async function logout() {
  abortUploads();
  try { await api("/api/auth/logout", { method: "POST" }); } catch { /* vẫn về màn đăng nhập */ }
  byId("login-username").value = "";
  showLogin("Đã đăng xuất.", false);
}

function togglePasswordVisibility() {
  const input = byId("login-password");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  const toggle = byId("login-password-toggle");
  toggle.textContent = show ? "Ẩn" : "Hiện";
  toggle.setAttribute("aria-pressed", String(show));
  toggle.setAttribute("aria-label", show ? "Ẩn mật khẩu" : "Hiện mật khẩu");
}

/* ---------- Đổi mật khẩu ---------- */

function setPasswordPanel(open) {
  byId("password-panel").hidden = !open;
  byId("password-toggle").setAttribute("aria-expanded", String(open));
  if (open) {
    byId("password-username").value = state.user?.username || "";
    status("password-status", "");
    byId("current-password").focus();
  } else {
    byId("password-form").reset();
  }
}

async function changePassword(event) {
  event.preventDefault();
  const currentPassword = byId("current-password").value;
  const newPassword = byId("new-password").value;
  const confirm = byId("confirm-password").value;
  if (!currentPassword) return fail("current-password", "Nhập mật khẩu hiện tại.");
  if (newPassword.length < 8 || newPassword.length > 128) return fail("new-password", "Mật khẩu mới cần 8–128 ký tự.");
  if (newPassword !== confirm) return fail("confirm-password", "Hai lần nhập mật khẩu mới không khớp.");
  if (newPassword === currentPassword) return fail("new-password", "Mật khẩu mới phải khác mật khẩu hiện tại.");
  status("password-status", "Đang đổi mật khẩu…");
  try {
    await api("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });
    byId("password-form").reset();
    status("password-status", "Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.");
  } catch (error) {
    if (error.status === 401) {
      // 401 có thể do sai mật khẩu hiện tại hoặc do phiên hết hạn — kiểm tra lại phiên.
      try {
        await api("/api/auth/me");
        return fail("current-password", "Mật khẩu hiện tại không đúng.");
      } catch {
        sessionExpired();
        return;
      }
    }
    status("password-status", error.message, true);
  }

  function fail(id, message) {
    status("password-status", message, true);
    byId(id).focus();
  }
}

/* ---------- Bảng quản trị & tab ---------- */

const TABS = ["lessons", "decks", "scenarios", "users"];

function selectTab(name, focus = false) {
  for (const tab of TABS) {
    const button = byId(`tab-${tab}`);
    const active = tab === name;
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
    byId(`panel-${tab}`).hidden = !active;
  }
  if (focus) byId(`tab-${name}`).focus();
}

function onTabKey(event) {
  const visible = TABS.filter((tab) => !byId(`tab-${tab}`).hidden);
  const index = visible.indexOf(event.target.id.replace("tab-", ""));
  if (index < 0) return;
  let next = null;
  if (event.key === "ArrowRight") next = visible[(index + 1) % visible.length];
  else if (event.key === "ArrowLeft") next = visible[(index - 1 + visible.length) % visible.length];
  else if (event.key === "Home") next = visible[0];
  else if (event.key === "End") next = visible[visible.length - 1];
  if (!next) return;
  event.preventDefault();
  selectTab(next, true);
}

async function enterDashboard(user) {
  state.user = user;
  byId("login-view").hidden = true;
  byId("boot-view").replaceChildren();
  byId("dashboard").hidden = false;
  byId("admin-user").hidden = false;
  byId("admin-user-name").textContent = user.username || "";
  byId("admin-user-role").textContent = ROLE_LABEL[user.role] || user.role || "";
  const isAdmin = user.role === "admin";
  byId("tab-users").hidden = !isAdmin;
  setPasswordPanel(false);
  selectTab("lessons");
  resetLessonForm();
  resetScenarioForm();
  document.title = "Quản trị · NegoLab";
  byId("dashboard-title").focus();
  try {
    const principles = await api("/api/principles");
    state.principles = Array.isArray(principles) ? principles : [];
  } catch {
    state.principles = [];
  }
  renderPrincipleSelects();
  await Promise.all([loadLessons(), loadDecks(), loadScenarios(), isAdmin ? loadUsers() : null]);
}

function renderPrincipleSelects() {
  const lessonSelect = byId("lesson-principle");
  const keep = lessonSelect.value;
  lessonSelect.replaceChildren(new Option("Không gắn", ""), ...state.principles.map((item) => new Option(item.title, item.id)));
  lessonSelect.value = state.principles.some((item) => item.id === keep) ? keep : "";
  const deckSelect = byId("upload-principle");
  const previous = deckSelect.value;
  const options = state.principles.map((item) => new Option(item.title, item.id));
  if (!options.length) options.push(new Option("Chưa có nguyên tắc", ""));
  deckSelect.replaceChildren(...options);
  if (previous && state.principles.some((item) => item.id === previous)) deckSelect.value = previous;
}

function actionButton(label, className, ariaLabel, onClick) {
  const button = node("button", `button button--small ${className}`, label);
  button.type = "button";
  button.setAttribute("aria-label", ariaLabel);
  button.addEventListener("click", onClick);
  return button;
}

function listItem(title, metaParts, tags = []) {
  const item = node("li", "admin-item");
  const main = node("div", "admin-item__main");
  const heading = node("h3", "admin-item__title", title);
  main.append(heading);
  if (tags.length) {
    const row = node("div", "tag-row");
    for (const [text, cls] of tags) row.append(node("span", `tag ${cls || ""}`, text));
    main.append(row);
  }
  const meta = metaParts.filter(Boolean).join(" · ");
  if (meta) main.append(node("p", "admin-item__meta", meta));
  item.append(main);
  const actions = node("div", "admin-item__actions");
  item.append(actions);
  return { item, actions };
}

function handleError(statusId, error) {
  if (error instanceof SessionExpired) return;
  status(statusId, error.message, true);
}

/* ---------- Bài giảng ---------- */

async function loadLessons() {
  const box = byId("lesson-list");
  box.replaceChildren(loadingBlock("Đang tải bài giảng…"));
  try {
    const lessons = await api("/api/lessons");
    state.lessons = Array.isArray(lessons) ? lessons : [];
    renderLessonList();
  } catch (error) {
    box.replaceChildren(errorBlock(error.status === 404 ? "Máy chủ chưa hỗ trợ bài giảng." : error.message, loadLessons));
  }
}

function renderLessonList() {
  const box = byId("lesson-list");
  if (!state.lessons.length) {
    box.replaceChildren(emptyBlock("Chưa có bài giảng", "Dùng biểu mẫu bên cạnh để đăng bài đầu tiên."));
    return;
  }
  const list = node("ul", "admin-list");
  for (const lesson of state.lessons) {
    const files = Array.isArray(lesson.attachments) ? lesson.attachments.length : Number(lesson.attachmentCount) || 0;
    const { item, actions } = listItem(lesson.title, [
      principleTitle(state.principles, lesson.principleId) || "Không gắn nguyên tắc",
      `${files} tệp`,
      lesson.videoUrl ? "có video" : "",
      formatDate(lesson.updatedAt || lesson.createdAt),
    ]);
    item.classList.toggle("is-editing", lesson.id === state.editingLessonId);
    actions.append(
      actionButton("Sửa", "button--ghost", `Sửa bài giảng “${lesson.title}”`, () => editLesson(lesson.id)),
      actionButton("Xóa", "button--danger", `Xóa bài giảng “${lesson.title}”`, () => deleteLesson(lesson)),
    );
    list.append(item);
  }
  box.replaceChildren(list);
}

function updateCounters() {
  for (const [id, max] of [["lesson-title", 120], ["lesson-summary", 400], ["lesson-content", 20000]]) {
    byId(`${id}-count`).textContent = `${byId(id).value.length}/${max}`;
  }
}

function resetLessonForm() {
  abortUploads();
  state.editingLessonId = null;
  state.uploads = [];
  byId("lesson-form").reset();
  byId("lesson-principle").value = "";
  byId("lesson-form-title").textContent = "Tạo bài giảng";
  byId("lesson-save").textContent = "Đăng bài giảng";
  byId("lesson-cancel").hidden = true;
  renderUploads();
  updateCounters();
  refreshPreview();
  if (state.lessons.length) renderLessonList();
}

async function editLesson(id) {
  status("lesson-status", "Đang tải bài giảng…");
  try {
    const lesson = await adminApi(`/api/lessons/${encodeURIComponent(id)}`);
    resetLessonForm();
    state.editingLessonId = lesson.id;
    byId("lesson-title").value = lesson.title || "";
    byId("lesson-principle").value = state.principles.some((item) => item.id === lesson.principleId) ? lesson.principleId : "";
    byId("lesson-summary").value = lesson.summary || "";
    byId("lesson-content").value = lesson.content || "";
    byId("lesson-video").value = lesson.videoUrl || "";
    state.uploads = (lesson.attachments || []).map((attachment) => ({
      key: ++state.uploadSeq, name: attachment.name, size: attachment.size, status: "done", progress: 1, attachment,
    }));
    byId("lesson-form-title").textContent = `Sửa bài giảng: ${lesson.title}`;
    byId("lesson-save").textContent = "Lưu thay đổi";
    byId("lesson-cancel").hidden = false;
    renderUploads();
    updateCounters();
    refreshPreview();
    renderLessonList();
    status("lesson-status", "");
    byId("lesson-editor").scrollIntoView({ block: "start", behavior: "smooth" });
    byId("lesson-form-title").focus({ preventScroll: true });
  } catch (error) {
    handleError("lesson-status", error);
  }
}

async function deleteLesson(lesson) {
  if (!window.confirm(`Xóa bài giảng “${lesson.title}”?\nTệp đính kèm cũng bị xóa và không thể khôi phục.`)) return;
  status("lesson-status", "Đang xóa…");
  try {
    await adminApi(`/api/admin/lessons/${encodeURIComponent(lesson.id)}`, { method: "DELETE" });
    if (state.editingLessonId === lesson.id) resetLessonForm();
    status("lesson-status", `Đã xóa bài giảng “${lesson.title}”.`);
    await loadLessons();
  } catch (error) {
    handleError("lesson-status", error);
  }
}

function lessonFromForm() {
  return {
    title: byId("lesson-title").value.trim(),
    principleId: byId("lesson-principle").value || null,
    summary: byId("lesson-summary").value.trim(),
    content: byId("lesson-content").value.replace(/\s+$/, ""),
    videoUrl: byId("lesson-video").value.trim(),
    attachments: state.uploads.filter((item) => item.status === "done").map((item) => item.attachment),
    updatedAt: new Date().toISOString(),
  };
}

async function saveLesson(event) {
  event.preventDefault();
  const lesson = lessonFromForm();
  if (!lesson.title) {
    status("lesson-status", "Nhập tiêu đề bài giảng (1–120 ký tự).", true);
    byId("lesson-title").focus();
    return;
  }
  if (lesson.videoUrl && !safeHttpsUrl(lesson.videoUrl)) {
    status("lesson-status", "Link video phải là địa chỉ https:// hợp lệ.", true);
    byId("lesson-video").focus();
    return;
  }
  if (state.uploads.some((item) => item.status === "uploading" || item.status === "queued")) {
    status("lesson-status", "Đang tải tệp lên — vui lòng đợi tải xong rồi lưu.", true);
    return;
  }
  const failed = state.uploads.filter((item) => item.status === "error").length;
  const body = {
    title: lesson.title,
    principleId: lesson.principleId,
    summary: lesson.summary,
    content: lesson.content,
    videoUrl: lesson.videoUrl,
    attachmentIds: lesson.attachments.map((item) => item.id),
  };
  const editing = state.editingLessonId;
  byId("lesson-save").disabled = true;
  status("lesson-status", editing ? "Đang lưu thay đổi…" : "Đang đăng bài giảng…");
  try {
    const saved = await adminApi(editing ? `/api/admin/lessons/${encodeURIComponent(editing)}` : "/api/admin/lessons", {
      method: editing ? "PUT" : "POST",
      body: JSON.stringify(body),
    });
    state.uploads = [];
    resetLessonForm();
    status("lesson-status", `${editing ? "Đã lưu" : "Đã đăng"} bài giảng “${saved?.title || lesson.title}”.${failed ? ` ${failed} tệp lỗi không được gắn.` : ""} Sinh viên có thể xem ở mục Bài giảng.`);
    await loadLessons();
  } catch (error) {
    handleError("lesson-status", error);
  } finally {
    byId("lesson-save").disabled = false;
  }
}

function refreshPreview() {
  const box = byId("lesson-preview-box");
  if (box.hidden) return;
  renderLessonDetail(byId("lesson-preview"), lessonFromForm(), state.principles, "h3");
}

function togglePreview() {
  const box = byId("lesson-preview-box");
  box.hidden = !box.hidden;
  byId("lesson-preview-toggle").setAttribute("aria-expanded", String(!box.hidden));
  byId("lesson-preview-toggle").textContent = box.hidden ? "Xem trước" : "Ẩn xem trước";
  refreshPreview();
  if (!box.hidden) box.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/* ---------- Tải tệp đính kèm ---------- */

function activeUploadCount() {
  return state.uploads.filter((item) => item.status !== "error").length;
}

function addFiles(files) {
  const added = [];
  for (const file of files) {
    const item = { key: ++state.uploadSeq, file, name: file.name, size: file.size, status: "queued", progress: 0, attachment: null, error: "" };
    const ext = fileExtension(file.name);
    if (activeUploadCount() >= MAX_ATTACHMENTS) {
      item.status = "error";
      item.error = `Đã đủ ${MAX_ATTACHMENTS} tệp cho một bài giảng.`;
    } else if (!ALLOWED_EXTENSIONS.includes(ext)) {
      item.status = "error";
      item.error = `Định dạng ${ext ? `.${ext}` : "không đuôi"} không được hỗ trợ.`;
    } else if (file.size > MAX_FILE_BYTES) {
      item.status = "error";
      item.error = `Tệp ${formatSize(file.size)} vượt quá giới hạn 50 MB.`;
    } else if (file.size === 0) {
      item.status = "error";
      item.error = "Tệp rỗng.";
    }
    state.uploads.push(item);
    added.push(item);
  }
  const rejected = added.filter((item) => item.status === "error").length;
  status("upload-files-status", `Đã thêm ${added.length - rejected} tệp vào hàng chờ${rejected ? `, ${rejected} tệp bị từ chối` : ""}.`);
  renderUploads();
  processQueue();
}

function uploadErrorMessage(xhr) {
  if (xhr.status === 413) return "Tệp vượt quá giới hạn 50 MB của máy chủ.";
  if (xhr.status === 415) return "Máy chủ không chấp nhận định dạng tệp này.";
  if (xhr.status === 403) return "Không có quyền tải tệp lên.";
  try {
    const data = JSON.parse(xhr.responseText);
    if (data?.error) return data.error;
  } catch { /* bỏ qua */ }
  return `Tải lên thất bại (${xhr.status || "mạng"}).`;
}

function processQueue() {
  if (state.uploads.some((item) => item.status === "uploading")) return;
  const item = state.uploads.find((entry) => entry.status === "queued");
  if (!item) return;
  item.status = "uploading";
  const xhr = new XMLHttpRequest();
  item.xhr = xhr;
  xhr.open("POST", "/api/admin/uploads");
  xhr.setRequestHeader("Content-Type", item.file.type || "application/octet-stream");
  xhr.setRequestHeader("X-File-Name", encodeURIComponent(item.file.name));
  xhr.upload.onprogress = (event) => {
    if (!event.lengthComputable) return;
    item.progress = event.loaded / event.total;
    const bar = document.querySelector(`[data-upload-key="${item.key}"] progress`);
    if (bar) bar.value = item.progress;
    const text = document.querySelector(`[data-upload-key="${item.key}"] .upload-item__status`);
    if (text) text.textContent = `Đang tải lên… ${Math.round(item.progress * 100)}%`;
  };
  xhr.onload = () => {
    item.xhr = null;
    if (xhr.status === 401) {
      item.status = "error";
      item.error = "Phiên đã hết hạn.";
      sessionExpired();
      return;
    }
    if (xhr.status === 201 || xhr.status === 200) {
      try {
        const attachment = JSON.parse(xhr.responseText);
        if (!attachment?.id) throw new Error();
        item.attachment = attachment;
        item.status = "done";
        item.progress = 1;
        status("upload-files-status", `Đã tải lên ${item.name}.`);
      } catch {
        item.status = "error";
        item.error = "Máy chủ trả về dữ liệu không hợp lệ.";
      }
    } else {
      item.status = "error";
      item.error = uploadErrorMessage(xhr);
      status("upload-files-status", `Lỗi tải ${item.name}: ${item.error}`);
    }
    renderUploads();
    refreshPreview();
    processQueue();
  };
  xhr.onerror = () => {
    item.xhr = null;
    item.status = "error";
    item.error = "Lỗi mạng khi tải tệp. Gỡ tệp rồi thử lại.";
    status("upload-files-status", `Lỗi tải ${item.name}.`);
    renderUploads();
    processQueue();
  };
  xhr.send(item.file);
  renderUploads();
}

function abortUploads() {
  for (const item of state.uploads) {
    if (item.xhr) { item.xhr.onload = item.xhr.onerror = null; item.xhr.abort(); item.xhr = null; }
  }
  state.uploads = state.uploads.filter((item) => item.status === "done");
}

function removeUpload(key) {
  const index = state.uploads.findIndex((item) => item.key === key);
  if (index < 0) return;
  const [item] = state.uploads.splice(index, 1);
  if (item.xhr) { item.xhr.onload = item.xhr.onerror = null; item.xhr.abort(); }
  status("upload-files-status", `Đã gỡ ${item.name}.`);
  renderUploads();
  refreshPreview();
  processQueue();
  byId("lesson-files").focus();
}

function renderUploads() {
  const list = byId("upload-list");
  list.replaceChildren();
  for (const item of state.uploads) {
    const li = node("li", `upload-item is-${item.status}`);
    li.dataset.uploadKey = String(item.key);
    const name = node("span", "upload-item__name", item.name);
    const size = formatSize(item.size);
    if (size) name.append(node("span", "attachment__size", ` · ${size}`));
    const remove = actionButton("Gỡ", "button--ghost", `Gỡ tệp ${item.name}`, () => removeUpload(item.key));
    li.append(name, remove);
    if (item.status === "uploading" || item.status === "queued") {
      const bar = node("progress", "");
      bar.max = 1;
      bar.value = item.progress;
      bar.setAttribute("aria-label", `Tiến độ tải ${item.name}`);
      li.append(bar);
    }
    const text = item.status === "done" ? "Đã tải lên ✓"
      : item.status === "error" ? item.error
        : item.status === "queued" ? "Đang chờ tải lên…"
          : `Đang tải lên… ${Math.round(item.progress * 100)}%`;
    li.append(node("p", "upload-item__status", text));
    list.append(li);
  }
  const busy = state.uploads.some((item) => item.status === "uploading" || item.status === "queued");
  byId("lesson-save").setAttribute("aria-disabled", String(busy));
}

function bindDropzone() {
  const zone = byId("dropzone");
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.classList.add("is-over");
  });
  zone.addEventListener("dragleave", (event) => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove("is-over");
  });
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    zone.classList.remove("is-over");
    if (event.dataTransfer?.files?.length) addFiles([...event.dataTransfer.files]);
  });
  byId("lesson-files").addEventListener("change", (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (files.length) addFiles(files);
  });
}

/* ---------- Bộ thẻ ---------- */

const deckSource = (deck) => deck.source || (String(deck.id).startsWith("sample-") ? "seed" : "uploaded");

async function loadDecks() {
  const box = byId("deck-list");
  box.replaceChildren(loadingBlock("Đang tải bộ thẻ…"));
  try {
    const decks = await api("/api/decks");
    state.decks = Array.isArray(decks) ? decks : [];
    renderDeckList();
  } catch (error) {
    box.replaceChildren(errorBlock(error.message, loadDecks));
  }
}

function renderDeckList() {
  const box = byId("deck-list");
  if (!state.decks.length) {
    box.replaceChildren(emptyBlock("Chưa có bộ thẻ", "Đăng bộ đầu tiên bằng biểu mẫu bên cạnh."));
    return;
  }
  const list = node("ul", "admin-list");
  for (const deck of state.decks) {
    const seed = deckSource(deck) === "seed";
    const count = Number.isFinite(Number(deck.cardCount)) ? Number(deck.cardCount) : deck.cards?.length || 0;
    const { item, actions } = listItem(deck.title, [principleTitle(state.principles, deck.principleId), `${count} thẻ`, formatDate(deck.updatedAt)],
      [[seed ? "Mẫu" : "Giáo viên đăng", seed ? "tag--seed" : "tag--teacher"]]);
    if (!seed) actions.append(actionButton("Xóa", "button--danger", `Xóa bộ thẻ “${deck.title}”`, () => deleteDeck(deck)));
    list.append(item);
  }
  box.replaceChildren(list);
}

async function deleteDeck(deck) {
  if (!window.confirm(`Xóa bộ thẻ “${deck.title}”?\nSinh viên sẽ không còn thấy bộ thẻ này. Không thể khôi phục.`)) return;
  status("upload-status", "Đang xóa bộ thẻ…");
  try {
    await adminApi(`/api/admin/decks/${encodeURIComponent(deck.id)}`, { method: "DELETE" });
    status("upload-status", `Đã xóa bộ thẻ “${deck.title}”.`);
    await loadDecks();
  } catch (error) {
    if (error.status === 403) status("upload-status", "Không thể xóa bộ thẻ mẫu.", true);
    else handleError("upload-status", error);
  }
}

// Trả về các hàng kèm số dòng gốc (tính cả header và dòng trống, 1-based).
function splitRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  let quoteLine = 1;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index++; }
      else { if (!quoted) quoteLine = line; quoted = !quoted; }
    } else if (char === delimiter && !quoted) {
      row.push(field.trim()); field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index++;
      row.push(field.trim()); field = "";
      if (row.some(Boolean)) rows.push({ line: rowLine, values: row });
      row = [];
      line++;
      rowLine = line;
    } else {
      if (char === "\n" || (char === "\r" && text[index + 1] !== "\n")) line++;
      field += char;
    }
  }
  if (quoted) throw new Error(`Dòng ${quoteLine}: dấu ngoặc kép chưa đóng, không đọc được phần còn lại của tệp.`);
  row.push(field.trim());
  if (row.some(Boolean)) rows.push({ line: rowLine, values: row });
  return rows;
}

function parseDelimited(source) {
  const text = source.replace(/^﻿/, "");
  if (!text.trim()) throw new Error("Hãy chọn tệp hoặc dán nội dung thẻ trước.");
  const firstLine = text.split(/\r?\n/).find((value) => value.trim()) || "";
  const delimiter = firstLine.includes("\t") ? "\t" : ",";
  const rows = splitRows(text, delimiter);
  if (!rows.length) throw new Error("Không tìm thấy thẻ hợp lệ.");
  const first = rows[0].values.map((value) => value.toLowerCase());
  if (/^(term|phrase|english|cụm từ|cụm tiếng anh|từ vựng)$/.test(first[0]) && /^(meaning|definition|vietnamese|nghĩa|nghĩa tiếng việt)$/.test(first[1] || "")) rows.shift();
  const cards = [];
  const errors = [];
  const seen = new Map();
  for (const { line, values } of rows) {
    const [term = "", meaning = "", example = ""] = values;
    const extra = values.slice(3).some(Boolean);
    let problem = "";
    if (!term && !meaning) problem = "thiếu cụm tiếng Anh và nghĩa tiếng Việt.";
    else if (!term) problem = "thiếu cụm tiếng Anh.";
    else if (!meaning) problem = "thiếu nghĩa tiếng Việt.";
    else if (extra) problem = "thừa cột — nếu nội dung có dấu phẩy, hãy đặt trong ngoặc kép.";
    else if (term.length > 200) problem = "cụm tiếng Anh dài quá 200 ký tự.";
    else if (meaning.length > 300) problem = "nghĩa dài quá 300 ký tự.";
    else if (example.length > 400) problem = "ví dụ dài quá 400 ký tự.";
    else {
      const key = term.toLocaleLowerCase("en");
      if (seen.has(key)) problem = `cụm “${term}” trùng với dòng ${seen.get(key)}.`;
      else seen.set(key, line);
    }
    if (problem) errors.push({ line, message: problem });
    else cards.push({ term, meaning, example });
  }
  return { cards, errors };
}

function previewImport() {
  const preview = byId("import-preview");
  state.importCards = [];
  state.importSkipped = 0;
  byId("publish-deck").disabled = true;
  let result;
  try {
    result = parseDelimited(byId("paste-cards").value);
  } catch (error) {
    preview.replaceChildren();
    status("upload-status", error.message, true);
    return;
  }
  const { cards, errors } = result;
  preview.replaceChildren(node("p", "import-summary", `Hợp lệ: ${cards.length} thẻ · Bỏ qua: ${errors.length} dòng lỗi.`));
  if (errors.length) {
    preview.append(node("p", "", "Các dòng bị bỏ qua (số dòng theo tệp gốc):"));
    const list = node("ul", "import-errors");
    for (const error of errors) list.append(node("li", "", `Dòng ${error.line}: ${error.message}`));
    preview.append(list);
  }
  if (cards.length) {
    preview.append(node("p", "", `Xem trước ${Math.min(5, cards.length)} thẻ hợp lệ đầu tiên:`));
    const table = node("table", "");
    const head = node("tr", "");
    for (const label of ["Cụm tiếng Anh", "Nghĩa", "Ví dụ"]) {
      const cell = node("th", "", label);
      cell.scope = "col";
      head.append(cell);
    }
    table.append(node("thead", ""));
    table.tHead.append(head);
    const body = node("tbody", "");
    for (const card of cards.slice(0, 5)) {
      const row = node("tr", "");
      row.append(node("td", "", card.term), node("td", "", card.meaning), node("td", "", card.example || "—"));
      body.append(row);
    }
    table.append(body);
    const wrap = node("div", "import-table-wrap");
    wrap.append(table);
    preview.append(wrap);
  }
  if (cards.length < 4) {
    status("upload-status", `Cần ít nhất 4 thẻ hợp lệ để đăng (hiện có ${cards.length}). Sửa các dòng lỗi rồi xem trước lại.`, true);
    return;
  }
  if (cards.length > 200) {
    status("upload-status", `Mỗi bộ tối đa 200 thẻ (hiện có ${cards.length} thẻ hợp lệ). Hãy tách thành nhiều bộ.`, true);
    return;
  }
  state.importCards = cards;
  state.importSkipped = errors.length;
  byId("publish-deck").disabled = false;
  status("upload-status", errors.length
    ? `Sẵn sàng đăng ${cards.length} thẻ hợp lệ; ${errors.length} dòng lỗi sẽ bị bỏ qua.`
    : "Xem trước thành công. Kiểm tra nội dung rồi đăng cho cả lớp.");
}

async function publishDeck() {
  const title = byId("deck-title").value.trim();
  const principleId = byId("upload-principle").value;
  if (!title || !principleId || !state.importCards.length) {
    status("upload-status", "Điền tên bộ thẻ, chọn nguyên tắc và xem trước thẻ.", true);
    return;
  }
  byId("publish-deck").disabled = true;
  status("upload-status", "Đang đăng bộ thẻ...");
  const skipped = state.importSkipped;
  try {
    const deck = await adminApi("/api/admin/decks", {
      method: "POST",
      body: JSON.stringify({ title, principleId, cards: state.importCards }),
    });
    const count = deck?.cardCount ?? deck?.cards?.length ?? state.importCards.length;
    byId("deck-title").value = "";
    byId("paste-cards").value = "";
    byId("file-input").value = "";
    byId("import-preview").replaceChildren();
    state.importCards = [];
    state.importSkipped = 0;
    status("upload-status", `Đã đăng “${deck?.title || title}” với ${count} thẻ${skipped ? `, bỏ qua ${skipped} dòng lỗi` : ""}. Cả lớp có thể mở ở trang Từ vựng.`);
    await loadDecks();
  } catch (error) {
    handleError("upload-status", error);
  } finally {
    byId("publish-deck").disabled = !state.importCards.length;
  }
}

async function onFileSelected() {
  const file = byId("file-input").files?.[0];
  if (!file) return;
  if (file.size > 512_000) {
    status("upload-status", "Tệp quá lớn. Giới hạn 500 KB.", true);
    return;
  }
  byId("paste-cards").value = await file.text();
  state.importCards = [];
  byId("publish-deck").disabled = true;
  byId("import-preview").replaceChildren();
  status("upload-status", "Đã đọc tệp. Bấm “Xem trước thẻ” để kiểm tra thẻ.");
}

/* ---------- Tình huống ---------- */

async function loadScenarios() {
  const box = byId("scenario-list");
  box.replaceChildren(loadingBlock("Đang tải tình huống…"));
  try {
    const scenarios = await api("/api/scenarios");
    state.scenarios = Array.isArray(scenarios) ? scenarios : [];
    renderScenarioList();
  } catch (error) {
    box.replaceChildren(errorBlock(error.message, loadScenarios));
  }
}

function renderScenarioList() {
  const box = byId("scenario-list");
  if (!state.scenarios.length) {
    box.replaceChildren(emptyBlock("Chưa có tình huống", "Tạo tình huống đầu tiên bằng biểu mẫu bên cạnh."));
    return;
  }
  const list = node("ul", "admin-list");
  for (const scenario of state.scenarios) {
    const custom = scenario.source === "custom";
    const level = LEVEL_LABEL[scenario.level] ? scenario.level : "B1";
    const { item, actions } = listItem(scenario.title, [`Sinh viên: ${scenario.studentRole || "—"}`, `AI: ${scenario.partnerRole || "—"}`],
      [[LEVEL_LABEL[level], `tag--${level.toLowerCase()}`], [custom ? "Giáo viên thêm" : "Mẫu", custom ? "tag--teacher" : "tag--seed"]]);
    item.classList.toggle("is-editing", scenario.id === state.editingScenarioId);
    if (custom) {
      actions.append(
        actionButton("Sửa", "button--ghost", `Sửa tình huống “${scenario.title}”`, () => editScenario(scenario)),
        actionButton("Xóa", "button--danger", `Xóa tình huống “${scenario.title}”`, () => deleteScenario(scenario)),
      );
    }
    list.append(item);
  }
  box.replaceChildren(list);
}

const SCENARIO_FIELDS = [
  ["title", "sc-title", 120, "Tên tình huống"],
  ["summary", "sc-summary", 400, "Bối cảnh"],
  ["studentRole", "sc-student", 120, "Vai của sinh viên"],
  ["partnerRole", "sc-partner", 120, "Vai của AI"],
  ["goal", "sc-goal", 400, "Mục tiêu"],
];

function resetScenarioForm() {
  state.editingScenarioId = null;
  byId("scenario-form").reset();
  byId("scenario-form-title").textContent = "Tạo tình huống";
  byId("scenario-save").textContent = "Lưu tình huống";
  byId("scenario-cancel").hidden = true;
  if (state.scenarios.length) renderScenarioList();
}

function editScenario(scenario) {
  state.editingScenarioId = scenario.id;
  for (const [key, id] of SCENARIO_FIELDS) byId(id).value = scenario[key] || "";
  byId("sc-level").value = LEVEL_LABEL[scenario.level] ? scenario.level : "B1";
  byId("scenario-form-title").textContent = `Sửa tình huống: ${scenario.title}`;
  byId("scenario-save").textContent = "Lưu thay đổi";
  byId("scenario-cancel").hidden = false;
  status("scenario-status", "");
  renderScenarioList();
  byId("scenario-form-title").scrollIntoView({ block: "start", behavior: "smooth" });
  byId("scenario-form-title").focus({ preventScroll: true });
}

async function saveScenario(event) {
  event.preventDefault();
  const body = { level: byId("sc-level").value };
  for (const [key, id, max, label] of SCENARIO_FIELDS) {
    const value = byId(id).value.trim();
    if (!value || value.length > max) {
      status("scenario-status", `${label}: cần 1–${max} ký tự.`, true);
      byId(id).focus();
      return;
    }
    body[key] = value;
  }
  const editing = state.editingScenarioId;
  byId("scenario-save").disabled = true;
  status("scenario-status", "Đang lưu…");
  try {
    await adminApi(editing ? `/api/admin/scenarios/${encodeURIComponent(editing)}` : "/api/admin/scenarios", {
      method: editing ? "PUT" : "POST",
      body: JSON.stringify(body),
    });
    resetScenarioForm();
    status("scenario-status", `${editing ? "Đã lưu" : "Đã tạo"} tình huống “${body.title}”. Sinh viên có thể luyện ngay ở mục Luyện nói.`);
    await loadScenarios();
  } catch (error) {
    if (error.status === 403) status("scenario-status", "Không thể sửa tình huống mẫu.", true);
    else handleError("scenario-status", error);
  } finally {
    byId("scenario-save").disabled = false;
  }
}

async function deleteScenario(scenario) {
  if (!window.confirm(`Xóa tình huống “${scenario.title}”?\nKhông thể khôi phục.`)) return;
  status("scenario-status", "Đang xóa…");
  try {
    await adminApi(`/api/admin/scenarios/${encodeURIComponent(scenario.id)}`, { method: "DELETE" });
    if (state.editingScenarioId === scenario.id) resetScenarioForm();
    status("scenario-status", `Đã xóa tình huống “${scenario.title}”.`);
    await loadScenarios();
  } catch (error) {
    if (error.status === 403) status("scenario-status", "Không thể xóa tình huống mẫu.", true);
    else handleError("scenario-status", error);
  }
}

/* ---------- Tài khoản (chỉ admin) ---------- */

async function loadUsers() {
  const box = byId("user-list");
  box.replaceChildren(loadingBlock("Đang tải tài khoản…"));
  try {
    const users = await adminApi("/api/admin/users");
    state.users = Array.isArray(users) ? users : Array.isArray(users?.users) ? users.users : [];
    renderUserList();
  } catch (error) {
    if (error instanceof SessionExpired) return;
    box.replaceChildren(errorBlock(error.status === 403 ? "Chỉ quản trị viên được quản lý tài khoản." : error.message, loadUsers));
  }
}

function renderUserList() {
  const box = byId("user-list");
  if (!state.users.length) {
    box.replaceChildren(emptyBlock("Chưa có tài khoản", ""));
    return;
  }
  const list = node("ul", "admin-list");
  for (const user of state.users) {
    const self = user.id === state.user?.id || user.username === state.user?.username;
    const tags = [[ROLE_LABEL[user.role] || user.role, user.role === "admin" ? "tag--c1" : "tag--teacher"]];
    if (self) tags.push(["Bạn", "tag--seed"]);
    const { item, actions } = listItem(user.username, [user.createdAt ? `Tạo ${formatDate(user.createdAt)}` : ""], tags);
    if (!self) actions.append(actionButton("Xóa", "button--danger", `Xóa tài khoản ${user.username}`, () => deleteUser(user)));
    list.append(item);
  }
  box.replaceChildren(list);
}

async function createUser(event) {
  event.preventDefault();
  const username = byId("user-username").value.trim().toLowerCase();
  const password = byId("user-password").value;
  const role = byId("user-role").value;
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    status("user-status", "Tên đăng nhập cần 3–32 ký tự: chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang.", true);
    byId("user-username").focus();
    return;
  }
  if (password.length < 8 || password.length > 128) {
    status("user-status", "Mật khẩu cần 8–128 ký tự.", true);
    byId("user-password").focus();
    return;
  }
  status("user-status", "Đang tạo tài khoản…");
  try {
    await adminApi("/api/admin/users", { method: "POST", body: JSON.stringify({ username, password, role }) });
    byId("user-form").reset();
    status("user-status", `Đã tạo tài khoản ${username} (${ROLE_LABEL[role]}). Hãy gửi mật khẩu cho người dùng qua kênh riêng.`);
    await loadUsers();
  } catch (error) {
    handleError("user-status", error);
  }
}

async function deleteUser(user) {
  if (!window.confirm(`Xóa tài khoản “${user.username}”?\nNgười này sẽ không đăng nhập được nữa. Không thể khôi phục.`)) return;
  status("user-status", "Đang xóa…");
  try {
    await adminApi(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: "DELETE" });
    status("user-status", `Đã xóa tài khoản ${user.username}.`);
    await loadUsers();
  } catch (error) {
    handleError("user-status", error);
  }
}

/* ---------- Khởi động ---------- */

function bindEvents() {
  byId("login-form").addEventListener("submit", login);
  byId("login-password-toggle").addEventListener("click", togglePasswordVisibility);
  byId("logout").addEventListener("click", logout);
  byId("password-toggle").addEventListener("click", () => setPasswordPanel(byId("password-panel").hidden));
  byId("password-cancel").addEventListener("click", () => { setPasswordPanel(false); byId("password-toggle").focus(); });
  byId("password-form").addEventListener("submit", changePassword);

  for (const tab of TABS) {
    byId(`tab-${tab}`).addEventListener("click", () => selectTab(tab));
    byId(`tab-${tab}`).addEventListener("keydown", onTabKey);
  }

  byId("lesson-form").addEventListener("submit", saveLesson);
  byId("lesson-form").addEventListener("input", () => { updateCounters(); refreshPreview(); });
  byId("lesson-form").addEventListener("change", refreshPreview);
  byId("lesson-new").addEventListener("click", () => {
    resetLessonForm();
    status("lesson-status", "");
    byId("lesson-title").focus();
  });
  byId("lesson-cancel").addEventListener("click", () => {
    resetLessonForm();
    status("lesson-status", "Đã hủy sửa.");
    byId("lesson-title").focus();
  });
  byId("lesson-preview-toggle").addEventListener("click", togglePreview);
  bindDropzone();

  byId("file-input").addEventListener("change", onFileSelected);
  byId("paste-cards").addEventListener("input", () => { state.importCards = []; byId("publish-deck").disabled = true; });
  byId("preview-import").addEventListener("click", previewImport);
  byId("publish-deck").addEventListener("click", publishDeck);

  byId("scenario-form").addEventListener("submit", saveScenario);
  byId("scenario-new").addEventListener("click", () => { resetScenarioForm(); status("scenario-status", ""); byId("sc-title").focus(); });
  byId("scenario-cancel").addEventListener("click", () => { resetScenarioForm(); status("scenario-status", "Đã hủy sửa."); byId("sc-title").focus(); });

  byId("user-form").addEventListener("submit", createUser);

  window.addEventListener("beforeunload", (event) => {
    if (state.uploads.some((item) => item.status === "uploading" || item.status === "queued")) event.preventDefault();
  });
}

async function init() {
  bindEvents();
  updateCounters();
  byId("boot-view").replaceChildren(loadingBlock("Đang kiểm tra phiên đăng nhập…"));
  try {
    const data = await api("/api/auth/me");
    if (data?.user) {
      enterDashboard(data.user);
      return;
    }
    showLogin();
  } catch (error) {
    if (error.status === 401) showLogin();
    else showLogin(error.status === 404 ? "Máy chủ chưa hỗ trợ đăng nhập tài khoản." : error.message);
  }
}

init();
