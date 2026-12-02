// Tiện ích dùng chung cho trang sinh viên (app.js) và trang quản trị (admin.js).
// Mọi nội dung đến từ máy chủ đều được gán bằng textContent / thuộc tính DOM, không dùng innerHTML.

export const byId = (id) => document.getElementById(id);

export function node(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content != null) element.textContent = String(content);
  return element;
}

export function status(id, message, isError = false) {
  const element = typeof id === "string" ? byId(id) : id;
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("status-error", isError);
}

export class ApiError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.status = statusCode;
  }
}

export async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
    });
  } catch {
    throw new ApiError("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.", 0);
  }
  if (response.status === 204) return null;
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(response.ok ? "Máy chủ trả về dữ liệu không hợp lệ." : `Yêu cầu thất bại (${response.status}).`, response.status);
  }
  if (!response.ok) throw new ApiError(data?.error || `Yêu cầu thất bại (${response.status}).`, response.status);
  return data;
}

// Bảng màu theo thứ tự nguyên tắc; nguyên tắc lạ dùng màu theo băm id.
const HUES = [212, 158, 32, 268, 190, 346, 96, 12];

function hash(text) {
  let value = 0;
  for (const char of String(text)) value = (value * 31 + char.codePointAt(0)) >>> 0;
  return value;
}

export function principleHue(principles, principleId) {
  const index = principles.findIndex((item) => item.id === principleId);
  return index >= 0 ? HUES[index % HUES.length] : HUES[hash(principleId || "none") % HUES.length];
}

export function principleTitle(principles, principleId) {
  return principles.find((item) => item.id === principleId)?.title || "";
}

const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}

// Ảnh bìa tự sinh: nền gradient theo màu nguyên tắc, họa tiết bong bóng hội thoại
// đặt theo băm tiêu đề, và chữ viết tắt của tiêu đề. Chỉ trang trí (aria-hidden).
export function coverArt(title, hue, variant = "deck") {
  const cover = node("div", `cover cover--${variant}`);
  cover.setAttribute("aria-hidden", "true");
  cover.style.setProperty("--hue", String(hue));
  const seed = hash(title);
  const svg = svgEl("svg", { viewBox: "0 0 320 180", preserveAspectRatio: "xMidYMid slice", focusable: "false" });
  const shift = (seed % 60) - 30;
  svg.append(
    svgEl("circle", { cx: 250 + shift, cy: 30, r: 70, class: "cover__ring" }),
    svgEl("circle", { cx: 40 - shift / 2, cy: 170, r: 54, class: "cover__ring" }),
    svgEl("rect", { x: 182 + shift / 2, y: 92, width: 104, height: 54, rx: 18, class: "cover__bubble" }),
    svgEl("path", { d: `M${206 + shift / 2} 146 l-10 16 l26 -16 z`, class: "cover__bubble" }),
    svgEl("rect", { x: 34, y: 34 + (seed % 20), width: 86, height: 40, rx: 14, class: "cover__bubble cover__bubble--soft" }),
  );
  for (let i = 0; i < 3; i++) {
    svg.append(svgEl("rect", { x: 198 + shift / 2, y: 106 + i * 10, width: 72 - i * 18, height: 5, rx: 2.5, class: "cover__line" }));
  }
  cover.append(svg);
  const initials = String(title || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toLocaleUpperCase("vi");
  cover.append(node("span", "cover__initials", initials || "?"));
  return cover;
}

export function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return "";
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

// Chỉ nhận id YouTube 11 ký tự hợp lệ từ các tên miền YouTube chính thức.
export function youtubeId(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl)); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.replace(/^www\.|^m\./, "");
  let id = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const match = /^\/(?:embed|shorts|live)\/([^/?#]+)/.exec(url.pathname);
      id = match?.[1] || null;
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function safeHttpsUrl(rawUrl) {
  try {
    const url = new URL(String(rawUrl));
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// Tệp đính kèm chỉ được phép trỏ tới /uploads/ cùng nguồn.
function safeUploadUrl(rawUrl) {
  return typeof rawUrl === "string" && /^\/uploads\/[A-Za-z0-9._-]+$/.test(rawUrl) ? rawUrl : null;
}

const EXT_KIND = {
  pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image",
  mp3: "audio", m4a: "audio", wav: "audio", ogg: "audio",
  mp4: "video", webm: "video",
  ppt: "office", pptx: "office", doc: "office", docx: "office", xlsx: "office",
};
export const ALLOWED_EXTENSIONS = Object.keys(EXT_KIND);

export function fileExtension(name) {
  const match = /\.([A-Za-z0-9]+)$/.exec(String(name || ""));
  return match ? match[1].toLowerCase() : "";
}

export function attachmentKind(attachment) {
  const mime = String(attachment?.mime || "");
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return EXT_KIND[fileExtension(attachment?.name || attachment?.url)] || "office";
}

const KIND_LABEL = { pdf: "PDF", image: "Ảnh", audio: "Âm thanh", video: "Video", office: "Tài liệu" };

function renderAttachment(attachment) {
  const item = node("li", "attachment");
  const kind = attachmentKind(attachment);
  const url = safeUploadUrl(attachment?.url);
  const name = attachment?.name || "Tệp đính kèm";
  const head = node("div", "attachment__head");
  head.append(node("span", `attachment__kind attachment__kind--${kind}`, KIND_LABEL[kind]));
  const info = node("div", "attachment__info");
  info.append(node("strong", "attachment__name", name));
  const size = formatSize(attachment?.size);
  if (size) info.append(node("span", "attachment__size", size));
  head.append(info);
  item.append(head);
  if (!url) {
    item.append(node("p", "field-hint", "Tệp chưa sẵn sàng để xem."));
    return item;
  }
  const actions = node("div", "attachment__actions");
  if (kind === "pdf") {
    const view = node("button", "button button--primary button--small", "Xem PDF");
    view.type = "button";
    view.setAttribute("aria-expanded", "false");
    const open = node("a", "button button--outline button--small", "Mở tab mới");
    open.href = url;
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    actions.append(view, open);
    item.append(actions);
    let frame = null;
    view.addEventListener("click", () => {
      if (!frame) {
        frame = node("iframe", "attachment__pdf");
        frame.src = url;
        frame.title = `Xem trước PDF: ${name}`;
        frame.loading = "lazy";
        item.append(frame);
      } else {
        frame.hidden = !frame.hidden;
      }
      const open = !frame.hidden;
      view.textContent = open ? "Ẩn PDF" : "Xem PDF";
      view.setAttribute("aria-expanded", String(open));
    });
  } else if (kind === "image") {
    const link = node("a", "attachment__image-link");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const image = node("img", "attachment__image");
    image.src = url;
    image.alt = name;
    image.loading = "lazy";
    link.append(image);
    item.append(link);
  } else if (kind === "audio" || kind === "video") {
    const media = node(kind, `attachment__${kind}`);
    media.controls = true;
    media.preload = "metadata";
    media.src = url;
    media.setAttribute("aria-label", name);
    media.append(document.createTextNode("Trình duyệt không phát được tệp này. "));
    item.append(media);
    const download = node("a", "button button--outline button--small", "Tải về");
    download.href = url;
    download.download = name;
    actions.append(download);
    item.append(actions);
  } else {
    const download = node("a", "button button--primary button--small", "Tải về");
    download.href = url;
    download.download = name;
    actions.append(download);
    item.append(actions);
  }
  return item;
}

// Hiển thị chi tiết bài giảng — dùng cho trang sinh viên và phần xem trước ở trang quản trị.
export function renderLessonDetail(container, lesson, principles, headingLevel = "h1") {
  container.replaceChildren();
  const header = node("header", "lesson-detail__header");
  const principle = principleTitle(principles, lesson.principleId);
  if (principle) header.append(node("span", "tag", principle));
  const title = node(headingLevel, "lesson-detail__title", lesson.title || "Bài giảng chưa có tiêu đề");
  title.tabIndex = -1;
  title.id = `${container.id || "lesson"}-title`;
  header.append(title);
  const date = formatDate(lesson.updatedAt || lesson.createdAt);
  if (date) header.append(node("p", "lesson-detail__date", `Cập nhật ${date}`));
  if (lesson.summary) header.append(node("p", "lesson-detail__summary", lesson.summary));
  container.append(header);

  const videoUrl = String(lesson.videoUrl || "").trim();
  if (videoUrl) {
    const block = node("section", "lesson-block");
    block.setAttribute("aria-label", "Video bài giảng");
    block.append(node("h2", "lesson-block__title", "Video"));
    const id = youtubeId(videoUrl);
    if (id) {
      const frameWrap = node("div", "video-frame");
      const frame = node("iframe", "");
      frame.src = `https://www.youtube-nocookie.com/embed/${id}`;
      frame.title = `Video: ${lesson.title || "bài giảng"}`;
      frame.loading = "lazy";
      frame.allow = "accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen";
      frame.allowFullscreen = true;
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frameWrap.append(frame);
      block.append(frameWrap);
    } else {
      const href = safeHttpsUrl(videoUrl);
      if (href) {
        const link = node("a", "button button--primary", "Mở video trong tab mới ↗");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        block.append(link);
        block.append(node("p", "field-hint", new URL(href).hostname));
      } else {
        block.append(node("p", "field-hint", "Liên kết video không hợp lệ (cần bắt đầu bằng https://)."));
      }
    }
    container.append(block);
  }

  if (lesson.content) {
    const block = node("section", "lesson-block");
    block.setAttribute("aria-label", "Nội dung bài giảng");
    block.append(node("h2", "lesson-block__title", "Nội dung"));
    block.append(node("div", "lesson-content", lesson.content));
    container.append(block);
  }

  const attachments = Array.isArray(lesson.attachments) ? lesson.attachments : [];
  if (attachments.length) {
    const block = node("section", "lesson-block");
    block.setAttribute("aria-label", "Tệp đính kèm");
    block.append(node("h2", "lesson-block__title", `Tệp đính kèm (${attachments.length})`));
    const list = node("ul", "attachment-list");
    for (const attachment of attachments) list.append(renderAttachment(attachment));
    block.append(list);
    container.append(block);
  }

  if (!videoUrl && !lesson.content && !attachments.length) {
    container.append(node("p", "empty-note", "Bài giảng này chưa có nội dung."));
  }
  return title;
}

export function loadingBlock(message = "Đang tải…") {
  const box = node("div", "state state--loading");
  box.setAttribute("role", "status");
  box.append(node("span", "spinner"), node("span", "", message));
  box.firstChild.setAttribute("aria-hidden", "true");
  return box;
}

export function emptyBlock(title, message) {
  const box = node("div", "state state--empty");
  box.append(node("strong", "", title));
  if (message) box.append(node("p", "", message));
  return box;
}

export function errorBlock(message, onRetry) {
  const box = node("div", "state state--error");
  box.setAttribute("role", "alert");
  box.append(node("strong", "", "Không tải được dữ liệu"), node("p", "", message));
  if (onRetry) {
    const button = node("button", "button button--outline button--small", "Thử lại");
    button.type = "button";
    button.addEventListener("click", onRetry);
    box.append(button);
  }
  return box;
}
