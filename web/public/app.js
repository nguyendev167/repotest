import {
  byId, node, status, api, principleHue, principleTitle, coverArt, formatDate,
  renderLessonDetail, loadingBlock, emptyBlock, errorBlock,
} from "/shared.js?v=4";

const rubricNames = {
  clarity: "Rõ ý",
  grammar: "Ngữ pháp",
  negotiation_phrases: "Cụm từ đàm phán",
  strategy: "Chiến lược",
};
// Server chấp nhận tối đa 24 mục hội thoại (lượt sinh viên + lượt AI) mỗi yêu cầu.
const MAX_HISTORY = 24;
const MAX_STUDENT_TURNS = Math.floor(MAX_HISTORY / 2);
const ttsSupported = "speechSynthesis" in window;
const PROGRESS_KEY = "negolab.progress.v1";
const LEVEL_LABEL = { B1: "B1 · Cơ bản", B2: "B2 · Trung cấp", C1: "C1 · Nâng cao" };

const state = {
  route: { view: "vocab" },
  query: "",
  principles: [],
  scenarios: [],
  scenariosStatus: "loading",
  scenariosError: "",
  scenarioId: null,
  allDecks: [],
  decksStatus: "loading",
  decksError: "",
  lessons: [],
  lessonsStatus: "idle",
  lessonsError: "",
  lessonFilter: "",
  lessonCache: new Map(),
  deck: null,
  order: [],
  cardIndex: 0,
  cardRevealed: false,
  recall: new Map(),
  quiz: null,
  sessionActive: false,
  waiting: false,
  history: [],
  recognition: null,
  listening: false,
  recognizedText: "",
  recognitionError: false,
  draftBeforeMic: "",
  ttsEnabled: ttsSupported,
  speaking: false,
};

/* ---------- Tiến độ cá nhân (chỉ lưu trên trình duyệt này) ---------- */

function readProgress() {
  try {
    const data = JSON.parse(window.localStorage.getItem(PROGRESS_KEY) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function writeProgress(data) {
  try { window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(data)); } catch { /* bỏ qua khi bị chặn lưu trữ */ }
}

const cardKey = (card) => String(card?.id || card?.term || "");

function deckProgress(deckId) {
  const entry = readProgress().decks?.[deckId];
  return new Set(Array.isArray(entry?.known) ? entry.known : []);
}

function saveCardRecall(card, value) {
  if (!state.deck || !card) return;
  const data = readProgress();
  data.decks = data.decks && typeof data.decks === "object" ? data.decks : {};
  const known = new Set(Array.isArray(data.decks[state.deck.id]?.known) ? data.decks[state.deck.id].known : []);
  if (value === "known") known.add(cardKey(card));
  else known.delete(cardKey(card));
  data.decks[state.deck.id] = { known: [...known] };
  data.lastDeck = state.deck.id;
  writeProgress(data);
}

function renderProgressCard() {
  const data = readProgress();
  let known = 0;
  let studied = 0;
  let total = 0;
  for (const deck of state.allDecks) {
    const cards = deck.cards || [];
    total += cards.length;
    const entry = data.decks?.[deck.id];
    if (!entry) continue;
    studied++;
    const keys = new Set(entry.known || []);
    known += cards.filter((card) => keys.has(cardKey(card))).length;
  }
  byId("progress-known").textContent = String(known);
  byId("progress-decks").textContent = String(studied);
  byId("progress-bar").style.width = total ? `${Math.round((known / total) * 100)}%` : "0%";
  byId("progress-note").textContent = total
    ? `Đã nhớ ${known}/${total} thẻ trong thư viện. Tiến độ chỉ lưu trên trình duyệt này.`
    : "Tiến độ chỉ lưu trên trình duyệt này.";
}

/* ---------- Điều hướng theo hash ---------- */

const VIEWS = ["vocab", "deck", "speaking", "practice", "lessons", "lesson"];
const NAV_OF = { vocab: "vocab", deck: "vocab", speaking: "speaking", practice: "speaking", lessons: "lessons", lesson: "lessons" };

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map((part) => {
    try { return decodeURIComponent(part); } catch { return ""; }
  });
  if (parts[0] === "vocab" && parts[1] === "deck" && parts[2]) return { view: "deck", id: parts[2], quiz: parts[3] === "quiz" };
  if (parts[0] === "speaking" && parts[1]) return { view: "practice", id: parts[1] };
  if (parts[0] === "speaking") return { view: "speaking" };
  if (parts[0] === "lessons" && parts[1]) return { view: "lesson", id: parts[1] };
  if (parts[0] === "lessons") return { view: "lessons" };
  return { view: "vocab" };
}

const VIEW_TITLE = { vocab: "Từ vựng", deck: "Học bộ thẻ", speaking: "Luyện nói", practice: "Phòng luyện nói", lessons: "Bài giảng", lesson: "Bài giảng" };

function handleRoute(initial = false) {
  const previous = state.route;
  const route = parseRoute();
  if (previous.view === "practice" && route.view !== "practice") {
    stopListening();
    stopSpeaking();
  }
  state.route = route;
  for (const view of VIEWS) byId(`view-${view}`).hidden = view !== route.view;
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === NAV_OF[route.view]) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = `${VIEW_TITLE[route.view]} · NegoLab`;
  closeDrawer(false);
  let focusTarget = null;
  if (route.view === "vocab") renderDeckGroups();
  if (route.view === "deck") focusTarget = openDeckRoute(route);
  if (route.view === "speaking") renderScenarioGrid();
  if (route.view === "practice") focusTarget = openPracticeRoute(route);
  if (route.view === "lessons") { ensureLessons(); renderLessons(); }
  if (route.view === "lesson") openLessonRoute(route);
  if (!initial) {
    window.scrollTo({ top: 0 });
    const target = focusTarget || byId(`view-${route.view}`).querySelector("h1");
    if (target) {
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  }
}

/* ---------- Drawer ---------- */

function openDrawer() {
  const drawer = byId("drawer");
  drawer.hidden = false;
  byId("drawer-backdrop").hidden = false;
  byId("menu-toggle").setAttribute("aria-expanded", "true");
  document.body.classList.add("drawer-open");
  (drawer.querySelector('[aria-current="page"]') || drawer.querySelector("a"))?.focus();
}

function closeDrawer(restoreFocus = true) {
  const drawer = byId("drawer");
  if (drawer.hidden) return;
  const hadFocus = drawer.contains(document.activeElement);
  drawer.hidden = true;
  byId("drawer-backdrop").hidden = true;
  byId("menu-toggle").setAttribute("aria-expanded", "false");
  document.body.classList.remove("drawer-open");
  if (restoreFocus && hadFocus) byId("menu-toggle").focus();
}

function trapDrawerFocus(event) {
  if (event.key === "Escape") { event.preventDefault(); closeDrawer(); return; }
  if (event.key !== "Tab") return;
  const focusable = [...byId("drawer").querySelectorAll("a[href], button:not([disabled])")];
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

/* ---------- Tìm kiếm phía client ---------- */

const normalize = (text) => String(text || "").toLocaleLowerCase("vi").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");

function matches(...fields) {
  const query = normalize(state.query.trim());
  if (!query) return true;
  return fields.some((field) => normalize(field).includes(query));
}

function announceSearch(count, noun) {
  byId("search-status").textContent = state.query.trim() ? `Tìm thấy ${count} ${noun} phù hợp.` : "";
}

function onSearch() {
  state.query = byId("search-input").value;
  const view = state.route.view;
  if (view === "deck") { location.hash = "#/vocab"; return; }
  if (view === "lesson") { location.hash = "#/lessons"; return; }
  if (view === "practice") { location.hash = "#/speaking"; return; }
  if (view === "vocab") renderDeckGroups();
  if (view === "speaking") renderScenarioGrid();
  if (view === "lessons") renderLessons();
}

/* ---------- Từ vựng: danh sách bộ thẻ ---------- */

async function loadDecks() {
  state.decksStatus = "loading";
  if (state.route.view === "vocab") renderDeckGroups();
  try {
    const decks = await api("/api/decks");
    state.allDecks = Array.isArray(decks) ? decks : [];
    state.decksStatus = "ready";
  } catch (error) {
    state.decksStatus = "error";
    state.decksError = error.message;
  }
  renderProgressCard();
  updateHeroButtons();
  if (state.route.view === "vocab") renderDeckGroups();
  if (state.route.view === "deck") openDeckRoute(state.route);
}

const deckCardCount = (deck) => (Array.isArray(deck.cards) ? deck.cards.length : Number(deck.cardCount) || 0);

function deckCard(deck) {
  const card = node("article", "deck-card");
  card.append(coverArt(deck.title, principleHue(state.principles, deck.principleId)));
  const body = node("div", "deck-card__body");
  body.append(node("h3", "deck-card__title", deck.title));
  const total = deckCardCount(deck);
  const known = [...deckProgress(deck.id)].filter((key) => (deck.cards || []).some((item) => cardKey(item) === key)).length;
  const meta = node("p", "deck-card__meta", `${total} thẻ`);
  if (known) meta.append(node("span", "deck-card__known", ` · đã nhớ ${known}`));
  body.append(meta);
  const link = node("a", "button button--primary button--block deck-card__cta", "BẮT ĐẦU HỌC");
  link.href = `#/vocab/deck/${encodeURIComponent(deck.id)}`;
  link.setAttribute("aria-label", `Bắt đầu học bộ “${deck.title}”, ${total} thẻ`);
  body.append(link);
  card.append(body);
  return card;
}

function renderDeckGroups() {
  const container = byId("deck-groups");
  if (state.decksStatus === "loading") { container.replaceChildren(loadingBlock("Đang tải bộ thẻ…")); return; }
  if (state.decksStatus === "error") { container.replaceChildren(errorBlock(state.decksError, loadDecks)); return; }
  if (!state.allDecks.length) {
    container.replaceChildren(emptyBlock("Chưa có bộ thẻ nào", "Giáo viên có thể đăng bộ thẻ trong trang Quản trị."));
    announceSearch(0, "bộ thẻ");
    return;
  }
  const groups = [...state.principles.map((item) => ({ id: item.id, title: item.title, description: item.description }))];
  const known = new Set(groups.map((group) => group.id));
  if (state.allDecks.some((deck) => !known.has(deck.principleId))) groups.push({ id: "__other", title: "Khác", description: "" });
  container.replaceChildren();
  let shown = 0;
  for (const group of groups) {
    const decks = state.allDecks.filter((deck) => (group.id === "__other" ? !known.has(deck.principleId) : deck.principleId === group.id))
      .filter((deck) => matches(deck.title, group.title, ...(deck.cards || []).flatMap((item) => [item.term, item.meaning])));
    if (!decks.length) continue;
    shown += decks.length;
    const section = node("section", "group");
    const headingId = `group-${group.id}`;
    section.setAttribute("aria-labelledby", headingId);
    const heading = node("h2", "group__title", group.title);
    heading.id = headingId;
    heading.append(node("span", "group__count", ` (${decks.length} bộ thẻ)`));
    section.append(heading);
    if (group.description) section.append(node("p", "group__desc", group.description));
    const grid = node("div", "card-grid card-grid--decks");
    for (const deck of decks) grid.append(deckCard(deck));
    section.append(grid);
    container.append(section);
  }
  if (!shown) container.append(emptyBlock("Không tìm thấy bộ thẻ phù hợp", "Thử từ khóa khác hoặc xóa ô tìm kiếm."));
  announceSearch(shown, "bộ thẻ");
}

function preferredDeckId() {
  const last = readProgress().lastDeck;
  if (state.allDecks.some((deck) => deck.id === last)) return last;
  return state.allDecks.find((deck) => deckCardCount(deck) > 0)?.id || null;
}

function updateHeroButtons() {
  const ready = state.decksStatus === "ready" && Boolean(preferredDeckId());
  byId("hero-review").disabled = !ready;
  byId("hero-quiz").disabled = !ready;
}

/* ---------- Từ vựng: màn học ---------- */

function openDeckRoute(route) {
  const stateBox = byId("deck-state");
  const area = byId("study-area");
  if (state.decksStatus !== "ready") {
    area.hidden = true;
    byId("deck-title").textContent = "Bộ thẻ";
    byId("deck-meta").textContent = "";
    byId("deck-principle").textContent = "";
    byId("deck-cover-slot").replaceChildren();
    stateBox.replaceChildren(state.decksStatus === "error" ? errorBlock(state.decksError, loadDecks) : loadingBlock("Đang tải bộ thẻ…"));
    return byId("deck-title");
  }
  const deck = state.allDecks.find((item) => item.id === route.id);
  if (!deck) {
    area.hidden = true;
    byId("deck-title").textContent = "Không tìm thấy bộ thẻ";
    byId("deck-meta").textContent = "";
    byId("deck-principle").textContent = "";
    byId("deck-cover-slot").replaceChildren();
    stateBox.replaceChildren(emptyBlock("Bộ thẻ không tồn tại hoặc đã bị xóa.", "Quay lại danh sách để chọn bộ khác."));
    return byId("deck-title");
  }
  stateBox.replaceChildren();
  area.hidden = false;
  byId("deck-title").textContent = deck.title;
  const principle = principleTitle(state.principles, deck.principleId);
  byId("deck-principle").textContent = principle;
  byId("deck-principle").hidden = !principle;
  byId("deck-meta").textContent = `${deckCardCount(deck)} thẻ`;
  byId("deck-cover-slot").replaceChildren(coverArt(deck.title, principleHue(state.principles, deck.principleId), "mini"));
  document.title = `${deck.title} · NegoLab`;
  if (state.deck?.id !== deck.id) chooseDeck(deck);
  else renderCard();
  try {
    const data = readProgress();
    data.lastDeck = deck.id;
    writeProgress(data);
  } catch { /* không quan trọng */ }
  if (route.quiz && !quizBlockReason(deck.cards || [])) {
    startQuiz();
    return byId("quiz-options").querySelector("button");
  }
  return byId("deck-title");
}

function resetCardOrder(indices) {
  state.order = indices;
  state.cardIndex = 0;
  state.cardRevealed = false;
  byId("card-summary").hidden = true;
}

function chooseDeck(deck) {
  state.deck = deck || null;
  state.recall = new Map();
  resetCardOrder((state.deck?.cards || []).map((_, index) => index));
  byId("quiz-panel").hidden = true;
  byId("quiz-start").firstChild.textContent = "Bắt đầu quiz ";
  state.quiz = null;
  renderCard();
}

function currentCard() {
  const cards = state.deck?.cards || [];
  return cards[state.order[state.cardIndex]] || null;
}

function quizBlockReason(cards) {
  if (!state.deck) return "Chọn một bộ thẻ để làm quiz.";
  if (!cards.length) return "Bộ thẻ này chưa có thẻ nào để tạo câu hỏi.";
  if (new Set(cards.map((item) => item.meaning)).size < 2) {
    return "Chưa thể tạo quiz: bộ thẻ cần ít nhất 2 nghĩa khác nhau để có lựa chọn trắc nghiệm.";
  }
  return "";
}

function renderCard() {
  const cards = state.deck?.cards || [];
  const card = currentCard();
  const total = state.order.length;
  const flashcard = byId("flashcard");
  byId("flashcard-term").textContent = card?.term || (state.deck ? "Bộ thẻ này chưa có thẻ nào" : "Chọn một bộ thẻ để bắt đầu");
  byId("flashcard-meaning").textContent = card?.meaning || "";
  byId("flashcard-example").textContent = card?.example ? `Ví dụ: ${card.example}` : "";
  byId("flashcard-meaning").hidden = !card || !state.cardRevealed;
  byId("flashcard-example").hidden = !card || !state.cardRevealed || !card.example;
  byId("flashcard-side").textContent = card ? `CỤM DIỄN ĐẠT · ${state.cardRevealed ? "MẶT SAU" : "MẶT TRƯỚC"}` : "CỤM DIỄN ĐẠT";
  flashcard.classList.toggle("is-revealed", Boolean(card && state.cardRevealed));
  flashcard.tabIndex = card ? 0 : -1;
  flashcard.setAttribute("aria-disabled", String(!card));
  flashcard.setAttribute("aria-pressed", String(Boolean(card && state.cardRevealed)));
  byId("flip-card").disabled = !card;
  byId("flip-card").firstChild.textContent = state.cardRevealed ? "Ẩn nghĩa " : "Lật thẻ ";
  byId("prev-card").disabled = !card || state.cardIndex === 0;
  byId("next-card").disabled = !card || state.cardIndex === total - 1;
  const mark = card ? state.recall.get(state.order[state.cardIndex]) : null;
  byId("card-known").disabled = !card;
  byId("card-unknown").disabled = !card;
  byId("card-known").setAttribute("aria-pressed", String(mark === "known"));
  byId("card-unknown").setAttribute("aria-pressed", String(mark === "unknown"));
  const known = [...state.recall.values()].filter((value) => value === "known").length;
  byId("card-progress").textContent = card ? `${state.cardIndex + 1} / ${total} · đã nhớ ${known}` : "0 / 0";
  const reason = quizBlockReason(cards);
  byId("quiz-start").disabled = Boolean(reason);
  byId("quiz-reason").textContent = reason;
}

function flipCard() {
  if (!currentCard()) return;
  state.cardRevealed = !state.cardRevealed;
  renderCard();
}

function moveCard(step, trigger) {
  const next = state.cardIndex + step;
  if (next < 0 || next >= state.order.length) return;
  state.cardIndex = next;
  state.cardRevealed = false;
  renderCard();
  // Không để focus rơi mất khi nút vừa bấm bị vô hiệu ở thẻ đầu/cuối.
  if (trigger?.disabled) byId("flashcard").focus();
}

function showCardSummary() {
  const cards = state.deck?.cards || [];
  const known = [...state.recall.values()].filter((value) => value === "known").length;
  const unknown = [...state.recall.values()].filter((value) => value === "unknown").length;
  const unmarked = cards.length - known - unknown;
  byId("card-summary-text").textContent = `Bạn đã đi hết ${state.order.length} thẻ. Đã nhớ: ${known} · Chưa nhớ: ${unknown}`
    + `${unmarked > 0 ? ` · Chưa đánh dấu: ${unmarked}` : ""}. `
    + (unknown ? "Hãy ôn lại các thẻ chưa nhớ rồi thử làm quiz." : "Rất tốt! Thử làm quiz để kiểm tra lại.");
  byId("review-unknown").hidden = !unknown;
  byId("card-summary").hidden = false;
  byId("card-summary").focus();
}

function markCard(value) {
  const card = currentCard();
  if (!card) return;
  state.recall.set(state.order[state.cardIndex], value);
  saveCardRecall(card, value);
  renderProgressCard();
  if (state.cardIndex === state.order.length - 1) {
    renderCard();
    showCardSummary();
    return;
  }
  state.cardIndex++;
  state.cardRevealed = false;
  renderCard();
}

function reviewCards(onlyUnknown) {
  const cards = state.deck?.cards || [];
  const indices = cards.map((_, index) => index).filter((index) => !onlyUnknown || state.recall.get(index) === "unknown");
  if (!indices.length) return;
  if (!onlyUnknown) state.recall = new Map();
  resetCardOrder(indices);
  renderCard();
  byId("flashcard").focus();
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function startQuiz() {
  const cards = state.deck?.cards || [];
  if (quizBlockReason(cards)) return;
  state.quiz = { questions: shuffle(cards).slice(0, Math.min(5, cards.length)), index: 0, score: 0, answered: false, missed: [] };
  byId("quiz-panel").hidden = false;
  renderQuestion();
  byId("quiz-section").scrollIntoView({ block: "start", behavior: "smooth" });
  byId("quiz-options").querySelector("button")?.focus({ preventScroll: true });
}

function renderQuestion() {
  const quiz = state.quiz;
  const card = quiz.questions[quiz.index];
  quiz.answered = false;
  byId("quiz-results").hidden = true;
  byId("quiz-feedback").replaceChildren();
  byId("quiz-feedback").classList.remove("is-wrong");
  byId("quiz-next").hidden = true;
  byId("quiz-question").textContent = `“${card.term}” có nghĩa là gì?`;
  byId("quiz-progress").textContent = `Câu ${quiz.index + 1}/${quiz.questions.length}`;
  const distractors = shuffle([...new Set((state.deck.cards || []).map((item) => item.meaning).filter((meaning) => meaning !== card.meaning))]).slice(0, 3);
  const choices = shuffle([card.meaning, ...distractors]);
  const options = byId("quiz-options");
  options.replaceChildren();
  for (const choice of choices) {
    const button = node("button", "quiz-option", choice);
    button.type = "button";
    button.dataset.correct = String(choice === card.meaning);
    button.addEventListener("click", () => answerQuestion(button, choice === card.meaning, card));
    options.append(button);
  }
}

function answerQuestion(button, correct, card) {
  const quiz = state.quiz;
  if (quiz.answered) return;
  quiz.answered = true;
  if (correct) quiz.score++;
  else quiz.missed.push(card);
  button.classList.add("quiz-option--selected");
  for (const option of byId("quiz-options").querySelectorAll("button")) {
    option.disabled = true;
    if (option.dataset.correct === "true") {
      option.classList.add("quiz-option--correct");
      option.append(node("span", "quiz-option__tag", "✓ Đáp án đúng"));
    } else if (option === button) {
      option.classList.add("quiz-option--wrong");
      option.append(node("span", "quiz-option__tag", "✗ Lựa chọn của bạn"));
    }
  }
  const feedback = byId("quiz-feedback");
  feedback.classList.toggle("is-wrong", !correct);
  feedback.replaceChildren(document.createTextNode(correct ? "Chính xác!" : `Chưa đúng. Đáp án: ${card.meaning}`));
  if (card.example) feedback.append(node("span", "quiz-explain", `Ví dụ: ${card.example}`));
  byId("quiz-next").textContent = quiz.index === quiz.questions.length - 1 ? "Xem kết quả" : "Câu tiếp theo →";
  byId("quiz-next").hidden = false;
  byId("quiz-next").focus();
}

function nextQuestion() {
  const quiz = state.quiz;
  if (!quiz?.answered) return;
  quiz.index++;
  if (quiz.index < quiz.questions.length) {
    renderQuestion();
    byId("quiz-options").querySelector("button")?.focus();
    return;
  }
  byId("quiz-question").textContent = "Đã hoàn thành bài kiểm tra";
  byId("quiz-options").replaceChildren();
  byId("quiz-feedback").replaceChildren();
  byId("quiz-next").hidden = true;
  byId("quiz-progress").textContent = "Hoàn tất";
  const results = byId("quiz-results");
  results.replaceChildren(node("p", "", `Bạn đúng ${quiz.score}/${quiz.questions.length} câu.`));
  if (quiz.missed.length) {
    results.append(node("p", "", "Cụm cần ôn lại:"));
    const list = node("ul", "");
    for (const card of quiz.missed) list.append(node("li", "", `${card.term} — ${card.meaning}`));
    results.append(list);
  } else {
    results.append(node("p", "", "Không có câu sai. Tuyệt vời!"));
  }
  results.append(node("p", "", "Chọn “Làm lại” để ôn tiếp."));
  results.hidden = false;
  byId("quiz-start").firstChild.textContent = "Làm lại ";
  results.focus();
}

/* ---------- Luyện nói: danh sách tình huống ---------- */

async function loadScenarios() {
  state.scenariosStatus = "loading";
  if (state.route.view === "speaking") renderScenarioGrid();
  try {
    const scenarios = await api("/api/scenarios");
    state.scenarios = Array.isArray(scenarios) ? scenarios : [];
    state.scenariosStatus = "ready";
  } catch (error) {
    state.scenariosStatus = "error";
    state.scenariosError = error.message;
  }
  if (state.route.view === "speaking") renderScenarioGrid();
  if (state.route.view === "practice") openPracticeRoute(state.route);
}

const LEVEL_HUE = { B1: 158, B2: 212, C1: 268 };

function scenarioCard(scenario) {
  const level = LEVEL_LABEL[scenario.level] ? scenario.level : "B1";
  const card = node("article", "scenario-card");
  const tags = node("div", "tag-row");
  tags.append(node("span", `tag tag--level tag--${level.toLowerCase()}`, LEVEL_LABEL[level]));
  if (scenario.source === "custom") tags.append(node("span", "tag tag--teacher", "Giáo viên thêm"));
  card.append(coverArt(scenario.title, LEVEL_HUE[level], "scenario"));
  const body = node("div", "scenario-card__body");
  body.append(tags, node("h2", "scenario-card__title", scenario.title));
  if (scenario.summary) body.append(node("p", "scenario-card__summary", scenario.summary));
  const roles = node("dl", "role-list");
  for (const [label, value] of [["Vai của bạn", scenario.studentRole], ["AI đóng vai", scenario.partnerRole]]) {
    if (!value) continue;
    roles.append(node("dt", "", label), node("dd", "", value));
  }
  body.append(roles);
  const link = node("a", "button button--primary button--block", "LUYỆN TÌNH HUỐNG NÀY");
  link.href = `#/speaking/${encodeURIComponent(scenario.id)}`;
  link.setAttribute("aria-label", `Luyện tình huống “${scenario.title}”`);
  body.append(link);
  card.append(body);
  return card;
}

function renderScenarioGrid() {
  const grid = byId("scenario-grid");
  if (state.scenariosStatus === "loading") { grid.replaceChildren(loadingBlock("Đang tải tình huống…")); return; }
  if (state.scenariosStatus === "error") { grid.replaceChildren(errorBlock(state.scenariosError, loadScenarios)); return; }
  const items = state.scenarios.filter((item) => matches(item.title, item.summary, item.studentRole, item.partnerRole, item.goal));
  grid.replaceChildren(...items.map(scenarioCard));
  if (!state.scenarios.length) grid.append(emptyBlock("Chưa có tình huống luyện nói", "Giáo viên có thể thêm tình huống trong trang Quản trị."));
  else if (!items.length) grid.append(emptyBlock("Không tìm thấy tình huống phù hợp", "Thử từ khóa khác hoặc xóa ô tìm kiếm."));
  announceSearch(items.length, "tình huống");
}

/* ---------- Luyện nói: phòng luyện ---------- */

function currentScenario() {
  return state.scenarios.find((item) => item.id === state.scenarioId) || null;
}

function resetSession() {
  stopListening();
  stopSpeaking();
  state.sessionActive = false;
  state.history = [];
  const empty = node("div", "chat-empty");
  empty.append(node("strong", "", "Buổi luyện đang chờ bạn"), node("p", "", "Bắt đầu để AI vào vai đối tác đàm phán."));
  byId("chat-log").replaceChildren(empty);
  byId("speech-input").value = "";
  byId("feedback-panel").hidden = true;
  status("session-status", "Bấm “Bắt đầu luyện nói” để bắt đầu.");
}

function openPracticeRoute(route) {
  if (state.scenariosStatus !== "ready") {
    byId("practice-title").textContent = state.scenariosStatus === "error" ? "Không tải được tình huống" : "Đang tải tình huống…";
    byId("scenario-description").textContent = state.scenariosStatus === "error" ? state.scenariosError : "Vui lòng chờ trong giây lát.";
    byId("scenario-level").hidden = true;
    state.scenarioId = state.sessionActive ? state.scenarioId : null;
    setPracticeControls();
    return byId("practice-title");
  }
  if (route.id !== state.scenarioId) {
    if (state.sessionActive && (state.history.length || byId("speech-input").value.trim()) && currentScenario()
      && !window.confirm("Bạn đang có buổi luyện dở. Chuyển tình huống sẽ xóa hội thoại hiện tại. Tiếp tục?")) {
      location.replace(`#/speaking/${encodeURIComponent(state.scenarioId)}`);
      return null;
    }
    state.scenarioId = route.id;
    resetSession();
  }
  updateScenarioDescription();
  setPracticeControls();
  return byId("practice-title");
}

function updateScenarioDescription() {
  const current = currentScenario();
  const box = byId("scenario-description");
  const level = byId("scenario-level");
  if (!current) {
    byId("practice-title").textContent = "Không tìm thấy tình huống";
    box.textContent = "Tình huống này không tồn tại hoặc đã bị xóa. Quay lại danh sách để chọn tình huống khác.";
    level.hidden = true;
    return;
  }
  byId("practice-title").textContent = current.title;
  document.title = `${current.title} · Luyện nói · NegoLab`;
  const levelKey = LEVEL_LABEL[current.level] ? current.level : "B1";
  level.textContent = `${LEVEL_LABEL[levelKey]}${current.source === "custom" ? " · Giáo viên thêm" : ""}`;
  level.hidden = false;
  box.replaceChildren(node("p", "", current.summary));
  for (const [label, value] of [
    ["Vai của bạn", current.studentRole],
    ["AI đóng vai", current.partnerRole],
    ["Mục tiêu", current.goal],
  ]) {
    if (!value) continue;
    const line = node("p", "");
    line.append(node("strong", "", `${label}: `), document.createTextNode(value));
    box.append(line);
  }
}

function studentTurns() {
  return state.history.filter((turn) => turn.role === "student").length;
}

function turnLimitReached() {
  return state.history.length + 1 > MAX_HISTORY;
}

function updateTurnMeter() {
  const meter = byId("turn-meter");
  meter.classList.remove("is-warning", "is-limit");
  if (!state.sessionActive) {
    meter.textContent = `Mỗi buổi tối đa ${MAX_STUDENT_TURNS} lượt nói.`;
    return;
  }
  const remaining = Math.max(0, Math.floor((MAX_HISTORY + 1 - state.history.length) / 2));
  if (turnLimitReached() || remaining === 0) {
    meter.textContent = `Đã dùng hết ${MAX_STUDENT_TURNS} lượt nói. Bấm “Kết thúc & nhận xét” để xem góp ý.`;
    meter.classList.add("is-limit");
  } else if (remaining <= 2) {
    meter.textContent = `Còn ${remaining} lượt nói — sắp đạt giới hạn ${MAX_STUDENT_TURNS} lượt.`;
    meter.classList.add("is-warning");
  } else {
    meter.textContent = `Còn ${remaining}/${MAX_STUDENT_TURNS} lượt nói.`;
  }
}

function setPracticeControls() {
  const ready = state.sessionActive && !state.waiting;
  const atLimit = state.sessionActive && turnLimitReached();
  const hasTurn = studentTurns() > 0;
  byId("start-session").disabled = state.waiting || !currentScenario();
  byId("start-session").firstChild.textContent = state.sessionActive ? "Bắt đầu lại " : "Bắt đầu luyện nói ";
  byId("mic-button").disabled = !ready || !state.recognition || (atLimit && !state.listening);
  byId("speech-input").disabled = !ready || atLimit;
  byId("send-turn").disabled = !ready || atLimit;
  byId("finish-session").disabled = !ready || !hasTurn;
  byId("finish-hint").hidden = hasTurn;
  const mic = byId("mic-button");
  mic.classList.toggle("is-listening", state.listening);
  mic.setAttribute("aria-pressed", String(state.listening));
  mic.setAttribute("aria-label", state.listening ? "Dừng ghi âm" : "Bắt đầu nói");
  mic.querySelector(".mic-label").textContent = state.listening ? "Dừng ghi" : "Nói";
  updateTurnMeter();
}

function appendMessage(role, text) {
  byId("chat-log").querySelector(".chat-empty")?.remove();
  const message = node("article", `message message--${role}`);
  message.append(node("div", "message__meta", role === "student" ? "Bạn" : "Đối tác AI"));
  message.append(node("p", "message__text", text));
  if (role === "partner" && ttsSupported) {
    const replay = node("button", "message__replay", "Nghe lại");
    replay.type = "button";
    replay.setAttribute("aria-label", "Nghe lại câu trả lời này");
    replay.addEventListener("click", () => speak(text, true));
    message.append(replay);
  }
  byId("chat-log").append(message);
  message.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function setSpeaking(speaking) {
  state.speaking = speaking;
  byId("tts-stop").hidden = !speaking;
  byId("tts-status").textContent = speaking ? "AI đang đọc câu trả lời…" : "";
}

function renderTtsToggle() {
  const toggle = byId("tts-toggle");
  if (!ttsSupported) {
    toggle.disabled = true;
    toggle.setAttribute("aria-pressed", "false");
    toggle.textContent = "Đọc câu trả lời: không hỗ trợ";
    byId("tts-status").textContent = "Trình duyệt này không đọc thành tiếng được; câu trả lời vẫn hiển thị bằng chữ.";
    return;
  }
  toggle.setAttribute("aria-pressed", String(state.ttsEnabled));
  toggle.textContent = `Đọc câu trả lời: ${state.ttsEnabled ? "Bật" : "Tắt"}`;
}

function stopSpeaking() {
  if (ttsSupported) window.speechSynthesis.cancel();
  setSpeaking(false);
}

// force = người dùng chủ động bấm "Nghe lại"; tự động đọc chỉ khi bật chế độ đọc.
function speak(text, force = false) {
  if (!ttsSupported || (!force && !state.ttsEnabled)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 0.94;
  utterance.onstart = () => setSpeaking(true);
  utterance.onend = () => { if (!window.speechSynthesis.speaking) setSpeaking(false); };
  utterance.onerror = () => setSpeaking(false);
  setSpeaking(true);
  window.speechSynthesis.speak(utterance);
}

function stopListening() {
  if (state.listening && state.recognition) state.recognition.stop();
  state.listening = false;
  setPracticeControls();
}

function startSession() {
  if (!currentScenario()) return;
  if (state.sessionActive && (state.history.length || byId("speech-input").value.trim())
    && !window.confirm("Bắt đầu lại sẽ xóa hội thoại hiện tại. Bạn có chắc không?")) return;
  stopListening();
  stopSpeaking();
  state.sessionActive = true;
  state.history = [];
  byId("chat-log").replaceChildren();
  byId("speech-input").value = "";
  byId("feedback-panel").hidden = true;
  status("session-status", "Buổi luyện đã bắt đầu. Hãy nói bằng tiếng Anh hoặc nhập câu của bạn.");
  setPracticeControls();
  byId("speech-input").focus();
}

async function sendTurn() {
  const text = byId("speech-input").value.trim();
  if (!state.sessionActive || state.waiting) return;
  if (turnLimitReached()) {
    status("session-status", `Đã đạt giới hạn ${MAX_STUDENT_TURNS} lượt nói. Bấm “Kết thúc & nhận xét” để nhận góp ý.`, true);
    setPracticeControls();
    byId("finish-session").focus();
    return;
  }
  if (!text) {
    status("session-status", "Hãy nói hoặc nhập một câu tiếng Anh trước khi gửi.", true);
    return;
  }
  stopListening();
  const history = [...state.history, { role: "student", text }];
  state.waiting = true;
  setPracticeControls();
  status("session-status", "AI đang trả lời...");
  try {
    const { reply } = await api("/api/negotiation/turn", {
      method: "POST",
      body: JSON.stringify({ scenarioId: state.scenarioId, history }),
    });
    if (typeof reply !== "string" || !reply.trim()) throw new Error("AI chưa trả lời.");
    state.history = [...history, { role: "partner", text: reply.trim() }];
    appendMessage("student", text);
    appendMessage("partner", reply.trim());
    byId("speech-input").value = "";
    speak(reply.trim());
    status("session-status", turnLimitReached()
      ? `Đã đạt giới hạn ${MAX_STUDENT_TURNS} lượt nói. Bấm “Kết thúc & nhận xét” để nhận góp ý.`
      : "Đến lượt bạn. Tiếp tục thương lượng bằng tiếng Anh.");
  } catch (error) {
    status("session-status", `${error.message} Câu của bạn vẫn được giữ trong ô nhập — bấm “Gửi” để thử lại.`, true);
  } finally {
    state.waiting = false;
    setPracticeControls();
    if (state.sessionActive && turnLimitReached()) byId("finish-session").focus();
  }
}

function renderFeedback(data) {
  const panel = byId("feedback-content");
  panel.replaceChildren();
  panel.append(node("p", "feedback-summary", data.summary || "Buổi luyện đã hoàn thành."));
  const grid = node("div", "feedback-grid");
  for (const key of Object.keys(rubricNames)) {
    const item = Array.isArray(data.criteria) ? data.criteria.find((criterion) => criterion.key === key) : null;
    const card = node("article", "feedback-card");
    card.append(node("h3", "", rubricNames[key]));
    const score = Number(item?.score);
    card.append(node("strong", "feedback-score", Number.isFinite(score) ? `${score}/5` : "—"));
    card.append(node("p", "", item?.comment || "Chưa có nhận xét."));
    grid.append(card);
  }
  panel.append(grid);
  for (const [title, values] of [
    ["Điểm mạnh", data.strengths],
    ["Cần cải thiện", data.improvements],
  ]) {
    if (!Array.isArray(values) || !values.length) continue;
    panel.append(node("h3", "", title));
    const list = node("ul", "feedback-list");
    for (const value of values) list.append(node("li", "", value));
    panel.append(list);
  }
  if (Array.isArray(data.rewrites) && data.rewrites.length) {
    panel.append(node("h3", "", "Cách diễn đạt tốt hơn"));
    const list = node("ul", "feedback-list");
    for (const value of data.rewrites) {
      const text = typeof value === "string"
        ? value
        : `${value.original ? `“${value.original}” → ` : ""}${value.better || value.improved || value.suggestion || ""}${value.why || value.reason ? ` — ${value.why || value.reason}` : ""}`;
      if (text.trim()) list.append(node("li", "", text));
    }
    panel.append(list);
  }
  byId("feedback-panel").hidden = false;
  byId("feedback-panel").scrollIntoView({ block: "start", behavior: "smooth" });
}

async function finishSession() {
  if (!state.sessionActive || state.waiting || !studentTurns()) return;
  stopListening();
  stopSpeaking();
  state.waiting = true;
  setPracticeControls();
  status("session-status", "Đang phân tích bài nói theo 4 tiêu chí...");
  try {
    const feedback = await api("/api/negotiation/feedback", {
      method: "POST",
      body: JSON.stringify({ scenarioId: state.scenarioId, history: state.history }),
    });
    renderFeedback(feedback);
    state.sessionActive = false;
    status("session-status", "Đã hoàn thành. Luyện lại tình huống này hoặc chọn tình huống khác.");
  } catch (error) {
    status("session-status", `${error.message} Hội thoại vẫn được giữ — bạn có thể bấm “Kết thúc & nhận xét” lần nữa.`, true);
  } finally {
    state.waiting = false;
    setPracticeControls();
  }
}

function setupMicrophone() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    byId("mic-button").title = "Trình duyệt này chưa hỗ trợ nhận giọng nói. Hãy nhập câu vào ô bên cạnh.";
    setPracticeControls();
    return;
  }
  const recognition = new Recognition();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onresult = (event) => {
    let finalText = "";
    let interimText = "";
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      if (result.isFinal) finalText += result[0].transcript;
      else interimText += result[0].transcript;
    }
    if (finalText.trim()) state.recognizedText = finalText.trim();
    const shown = state.recognizedText || interimText.trim();
    // Chỉ thay nội dung ô nhập khi thực sự có kết quả nhận dạng.
    if (shown) byId("speech-input").value = shown;
  };
  recognition.onerror = (event) => {
    state.recognitionError = true;
    status("session-status", event.error === "not-allowed" || event.error === "service-not-allowed"
      ? "Micro bị từ chối. Hãy cấp quyền hoặc nhập câu bằng bàn phím."
      : "Không nhận được giọng nói. Hãy thử lại hoặc nhập câu bằng bàn phím.", true);
  };
  recognition.onend = () => {
    state.listening = false;
    // Không có kết quả cuối cùng → khôi phục câu đang soạn dở trước khi bật mic.
    if (!state.recognizedText || state.recognitionError) byId("speech-input").value = state.draftBeforeMic;
    setPracticeControls();
    if (state.recognizedText && !state.recognitionError && state.sessionActive) sendTurn();
  };
  state.recognition = recognition;
  setPracticeControls();
}

function toggleMicrophone() {
  if (!state.recognition || !state.sessionActive || state.waiting) return;
  if (state.listening) {
    state.recognition.stop();
    return;
  }
  if (turnLimitReached()) return;
  state.recognizedText = "";
  state.recognitionError = false;
  state.draftBeforeMic = byId("speech-input").value;
  stopSpeaking();
  try {
    state.recognition.start();
    state.listening = true;
    setPracticeControls();
    status("session-status", "Đang nghe... Hãy nói bằng tiếng Anh.");
  } catch {
    state.listening = false;
    setPracticeControls();
    status("session-status", "Không thể bật micro. Hãy thử lại hoặc nhập câu bằng bàn phím.", true);
  }
}

/* ---------- Bài giảng ---------- */

async function loadLessons() {
  state.lessonsStatus = "loading";
  if (state.route.view === "lessons") renderLessons();
  try {
    const lessons = await api("/api/lessons");
    state.lessons = Array.isArray(lessons) ? lessons : [];
    state.lessonsStatus = "ready";
  } catch (error) {
    state.lessonsStatus = "error";
    state.lessonsError = error.status === 404 ? "Máy chủ chưa hỗ trợ bài giảng." : error.message;
  }
  renderLessonFeature();
  if (state.route.view === "lessons") renderLessons();
}

function ensureLessons() {
  if (state.lessonsStatus === "idle") loadLessons();
}

function renderLessonFeature() {
  const text = byId("feature-lesson-text");
  if (state.lessonsStatus === "ready" && state.lessons.length) text.textContent = `Mới nhất: ${state.lessons[0].title}`;
  else text.textContent = "Đọc bài, xem video và tài liệu giáo viên đăng.";
}

function renderLessonFilters() {
  const row = byId("lesson-filters");
  const options = [{ id: "", title: "Tất cả" }, ...state.principles];
  row.replaceChildren();
  for (const option of options) {
    const button = node("button", "chip", option.title);
    button.type = "button";
    button.setAttribute("aria-pressed", String(state.lessonFilter === option.id));
    button.addEventListener("click", () => {
      state.lessonFilter = option.id;
      renderLessons();
    });
    row.append(button);
  }
}

function attachmentCount(lesson) {
  if (Array.isArray(lesson.attachments)) return lesson.attachments.length;
  return Number(lesson.attachmentCount) || 0;
}

function lessonCard(lesson) {
  const card = node("article", "lesson-card");
  card.append(coverArt(lesson.title, principleHue(state.principles, lesson.principleId), "lesson"));
  const body = node("div", "lesson-card__body");
  const principle = principleTitle(state.principles, lesson.principleId);
  if (principle) body.append(node("span", "tag", principle));
  body.append(node("h2", "lesson-card__title", lesson.title));
  if (lesson.summary) body.append(node("p", "lesson-card__summary", lesson.summary));
  const files = attachmentCount(lesson);
  const meta = [files ? `${files} tệp` : "Không có tệp", lesson.videoUrl ? "có video" : "", formatDate(lesson.updatedAt || lesson.createdAt)].filter(Boolean);
  body.append(node("p", "lesson-card__meta", meta.join(" · ")));
  const link = node("a", "button button--primary button--block lesson-card__cta", "XEM BÀI GIẢNG");
  link.href = `#/lessons/${encodeURIComponent(lesson.id)}`;
  link.setAttribute("aria-label", `Xem bài giảng “${lesson.title}”`);
  body.append(link);
  card.append(body);
  return card;
}

function renderLessons() {
  renderLessonFilters();
  const grid = byId("lesson-grid");
  if (state.lessonsStatus === "loading" || state.lessonsStatus === "idle") { grid.replaceChildren(loadingBlock("Đang tải bài giảng…")); return; }
  if (state.lessonsStatus === "error") { grid.replaceChildren(errorBlock(state.lessonsError, loadLessons)); return; }
  const items = state.lessons
    .filter((lesson) => !state.lessonFilter || lesson.principleId === state.lessonFilter)
    .filter((lesson) => matches(lesson.title, lesson.summary, principleTitle(state.principles, lesson.principleId)));
  grid.replaceChildren(...items.map(lessonCard));
  if (!state.lessons.length) grid.append(emptyBlock("Chưa có bài giảng nào", "Khi giáo viên đăng bài, bài giảng sẽ xuất hiện ở đây."));
  else if (!items.length) grid.append(emptyBlock("Không có bài giảng phù hợp", "Thử chọn nguyên tắc khác hoặc xóa ô tìm kiếm."));
  announceSearch(items.length, "bài giảng");
}

async function openLessonRoute(route) {
  const container = byId("lesson-detail");
  const id = route.id;
  if (state.lessonCache.has(id)) {
    const title = renderLessonDetail(container, state.lessonCache.get(id), state.principles);
    document.title = `${state.lessonCache.get(id).title} · Bài giảng · NegoLab`;
    title.focus({ preventScroll: true });
    return;
  }
  const heading = node("h1", "lesson-detail__title", "Đang tải bài giảng…");
  heading.tabIndex = -1;
  container.replaceChildren(heading, loadingBlock("Đang tải nội dung…"));
  try {
    const lesson = await api(`/api/lessons/${encodeURIComponent(id)}`);
    if (state.route.view !== "lesson" || state.route.id !== id) return;
    state.lessonCache.set(id, lesson);
    const title = renderLessonDetail(container, lesson, state.principles);
    document.title = `${lesson.title} · Bài giảng · NegoLab`;
    title.focus({ preventScroll: true });
  } catch (error) {
    if (state.route.view !== "lesson" || state.route.id !== id) return;
    const title = node("h1", "lesson-detail__title", error.status === 404 ? "Không tìm thấy bài giảng" : "Không tải được bài giảng");
    title.tabIndex = -1;
    container.replaceChildren(title, error.status === 404
      ? emptyBlock("Bài giảng không tồn tại hoặc đã bị xóa.", "Quay lại danh sách để chọn bài khác.")
      : errorBlock(error.message, () => openLessonRoute(route)));
    title.focus({ preventScroll: true });
  }
}

/* ---------- Khởi động ---------- */

function bindEvents() {
  window.addEventListener("hashchange", () => handleRoute());
  byId("menu-toggle").addEventListener("click", () => (byId("drawer").hidden ? openDrawer() : closeDrawer()));
  byId("drawer-close").addEventListener("click", () => closeDrawer());
  byId("drawer-backdrop").addEventListener("click", () => closeDrawer());
  byId("drawer").addEventListener("keydown", trapDrawerFocus);
  byId("drawer").addEventListener("click", (event) => {
    // Bấm lại mục đang mở cũng đóng drawer (hashchange không xảy ra).
    if (event.target.closest("a[href^='#']")) closeDrawer();
  });
  byId("search-form").addEventListener("submit", (event) => event.preventDefault());
  byId("search-input").addEventListener("input", onSearch);

  byId("hero-review").addEventListener("click", () => {
    const id = preferredDeckId();
    if (id) location.hash = `#/vocab/deck/${encodeURIComponent(id)}`;
  });
  byId("hero-quiz").addEventListener("click", () => {
    const id = preferredDeckId();
    if (id) location.hash = `#/vocab/deck/${encodeURIComponent(id)}/quiz`;
  });
  byId("hero-howto").addEventListener("click", () => {
    const panel = byId("howto");
    panel.hidden = !panel.hidden;
    byId("hero-howto").setAttribute("aria-expanded", String(!panel.hidden));
  });

  byId("start-session").addEventListener("click", startSession);
  byId("send-turn").addEventListener("click", sendTurn);
  byId("finish-session").addEventListener("click", finishSession);
  byId("mic-button").addEventListener("click", toggleMicrophone);
  byId("speech-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); sendTurn(); }
  });
  byId("tts-toggle").addEventListener("click", () => {
    state.ttsEnabled = !state.ttsEnabled;
    if (!state.ttsEnabled) stopSpeaking();
    renderTtsToggle();
  });
  byId("tts-stop").addEventListener("click", () => { stopSpeaking(); byId("tts-toggle").focus(); });
  byId("retry-scenario").addEventListener("click", startSession);
  byId("change-scenario").addEventListener("click", () => { location.hash = "#/speaking"; });

  byId("flashcard").addEventListener("click", flipCard);
  byId("flashcard").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); flipCard(); }
  });
  byId("flip-card").addEventListener("click", flipCard);
  byId("prev-card").addEventListener("click", (event) => moveCard(-1, event.currentTarget));
  byId("next-card").addEventListener("click", (event) => moveCard(1, event.currentTarget));
  byId("card-known").addEventListener("click", () => markCard("known"));
  byId("card-unknown").addEventListener("click", () => markCard("unknown"));
  byId("review-unknown").addEventListener("click", () => reviewCards(true));
  byId("review-all").addEventListener("click", () => reviewCards(false));
  byId("quiz-start").addEventListener("click", startQuiz);
  byId("quiz-next").addEventListener("click", nextQuestion);
}

async function init() {
  bindEvents();
  renderTtsToggle();
  setupMicrophone();
  setPracticeControls();
  renderCard();
  updateHeroButtons();
  handleRoute(true);
  try {
    const principles = await api("/api/principles");
    state.principles = Array.isArray(principles) ? principles : [];
  } catch {
    state.principles = [];
  }
  await Promise.all([loadDecks(), loadScenarios(), loadLessons()]);
}

init();
