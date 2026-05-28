const DAYS_IN_PROGRAM = 90;
const STORAGE_KEY = "n3-mobile-vocab-state-v1";
const WORDS = window.N3_WORDS || [];
const STROKES = window.N3_KANJI_STROKES || {};
const reviewIntervals = [1, 3, 7, 14, 30, 45];

let state = loadState();
let activeView = state.activeView || "today";
let meaningVisible = false;

const els = {
  dayTitle: document.querySelector("#dayTitle"),
  todayButton: document.querySelector("#todayButton"),
  leftCount: document.querySelector("#leftCount"),
  knownCount: document.querySelector("#knownCount"),
  dueCount: document.querySelector("#dueCount"),
  prevDay: document.querySelector("#prevDay"),
  nextDay: document.querySelector("#nextDay"),
  programLabel: document.querySelector("#programLabel"),
  percentLabel: document.querySelector("#percentLabel"),
  programMeter: document.querySelector("#programMeter"),
  tabButtons: [...document.querySelectorAll(".tab-button")],
  panels: [...document.querySelectorAll(".view")],
  cycleNotice: document.querySelector("#cycleNotice"),
  todayCard: document.querySelector("#todayCard"),
  reviewCard: document.querySelector("#reviewCard"),
  cardTemplate: document.querySelector("#cardTemplate"),
  kanjiBig: document.querySelector("#kanjiBig"),
  kanjiStrokeCount: document.querySelector("#kanjiStrokeCount"),
  kanjiWordCount: document.querySelector("#kanjiWordCount"),
  strokeImage: document.querySelector("#strokeImage"),
  strokeFallback: document.querySelector("#strokeFallback"),
  kanjiChips: document.querySelector("#kanjiChips"),
  kanjiWords: document.querySelector("#kanjiWords")
};

function todayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function dayFromStart() {
  const start = dateFromKey(state.startDate);
  const today = dateFromKey(todayKey());
  const diff = Math.floor((today - start) / 86400000) + 1;
  return clamp(diff, 1, DAYS_IN_PROGRAM);
}

function loadState() {
  const fallback = {
    startDate: todayKey(),
    selectedDay: null,
    activeView: "today",
    selectedKanji: "",
    ratings: {},
    history: []
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { ...fallback, ...saved, ratings: saved?.ratings || {}, history: saved?.history || [] };
  } catch {
    return fallback;
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function selectedDay() {
  return clamp(state.selectedDay || dayFromStart(), 1, DAYS_IN_PROGRAM);
}

function wordsForDay(day) {
  if (!WORDS.length) return [];

  const base = Math.floor(WORDS.length / DAYS_IN_PROGRAM);
  const remainder = WORDS.length % DAYS_IN_PROGRAM;
  const count = Math.max(1, base + (day <= remainder ? 1 : 0));
  const start = (day - 1) * base + Math.min(day - 1, remainder);

  if (start >= WORDS.length) return [WORDS[(day - 1) % WORDS.length]];
  return WORDS.slice(start, Math.min(start + count, WORDS.length));
}

function wordsUntil(day) {
  const ids = new Set();
  const result = [];
  for (let current = 1; current <= day; current += 1) {
    for (const word of wordsForDay(current)) {
      if (!ids.has(word.id)) {
        ids.add(word.id);
        result.push(word);
      }
    }
  }
  return result;
}

function uniqueWords(words) {
  const seen = new Set();
  return words.filter((word) => {
    if (seen.has(word.id)) return false;
    seen.add(word.id);
    return true;
  });
}

function ratingOf(word) {
  return state.ratings[word.id] || null;
}

function isCumulativeReviewDay(day) {
  return day % 7 === 0 || day === 30 || day === 60 || day === 90;
}

function dueReviewWords(day) {
  return wordsUntil(Math.max(1, day - 1))
    .filter((word) => {
      const rating = ratingOf(word);
      if (!rating) return false;
      return rating.dueDay <= day || rating.status === "unsure" || rating.status === "unknown";
    })
    .sort((a, b) => {
      const ar = ratingOf(a);
      const br = ratingOf(b);
      return (ar?.lastReviewedAt || 0) - (br?.lastReviewedAt || 0);
    });
}

function recentCumulativeWords(day) {
  if (!isCumulativeReviewDay(day)) return [];

  const first = Math.max(1, day - 6);
  const result = [];
  for (let current = first; current < day; current += 1) {
    result.push(...wordsForDay(current));
  }
  return result.filter((word) => ratingOf(word)?.status !== "know");
}

function todayQueue() {
  const day = selectedDay();
  const fresh = wordsForDay(day).filter((word) => !ratingOf(word));
  const oldDue = dueReviewWords(day).slice(0, 8);
  const cumulative = recentCumulativeWords(day).slice(0, 8);
  const retry = wordsForDay(day).filter((word) => ratingOf(word)?.status === "unknown");
  return uniqueWords([...fresh, ...oldDue, ...cumulative, ...retry]);
}

function reviewQueue() {
  const day = selectedDay();
  const trouble = wordsUntil(day).filter((word) => {
    const rating = ratingOf(word);
    return rating?.status === "unknown" || rating?.status === "unsure";
  });
  return uniqueWords([...dueReviewWords(day), ...trouble]);
}

function allKanji() {
  const chars = new Set();
  for (const word of wordsUntil(selectedDay())) {
    for (const char of word.word.match(/\p{Script=Han}/gu) || []) {
      chars.add(char);
    }
  }
  if (!chars.size) {
    for (const word of WORDS) {
      for (const char of word.word.match(/\p{Script=Han}/gu) || []) chars.add(char);
    }
  }
  return [...chars];
}

function wordsWithKanji(kanji) {
  return WORDS.filter((word) => word.word.includes(kanji));
}

function kanjiSvgUrl(kanji) {
  const code = kanji.codePointAt(0).toString(16).padStart(5, "0");
  return `https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${code}.svg`;
}

function speakJapanese(text) {
  if (!("speechSynthesis" in window)) {
    window.alert("이 브라우저에서는 음성 읽기를 지원하지 않습니다.");
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "ja-JP";
  utterance.rate = 0.86;
  utterance.pitch = 1;

  const voice = window.speechSynthesis
    .getVoices()
    .find((item) => item.lang.toLowerCase().startsWith("ja"));
  if (voice) utterance.voice = voice;

  window.speechSynthesis.speak(utterance);
}

function cardKind(word) {
  const day = selectedDay();
  if (wordsForDay(day).some((item) => item.id === word.id) && !ratingOf(word)) return "오늘 새 단어";
  if (ratingOf(word)?.status === "unknown") return "다시 보기";
  if (ratingOf(word)?.status === "unsure") return "헷갈린 단어";
  return "복습 단어";
}

function renderCard(container, queue, emptyTitle, emptyText) {
  container.classList.toggle("empty", queue.length === 0);
  container.innerHTML = "";

  if (!queue.length) {
    container.innerHTML = `
      <div class="empty-state">
        <h2>${emptyTitle}</h2>
        <p>${emptyText}</p>
      </div>
    `;
    return;
  }

  const word = queue[0];
  const fragment = els.cardTemplate.content.cloneNode(true);
  const meaning = fragment.querySelector('[data-role="meaning"]');

  fragment.querySelector('[data-role="kind"]').textContent = cardKind(word);
  fragment.querySelector('[data-role="position"]').textContent = `남은 카드 ${queue.length}`;
  fragment.querySelector('[data-role="word"]').textContent = word.word;
  fragment.querySelector('[data-role="reading"]').textContent = word.reading;
  fragment.querySelector('[data-role="meaning"]').textContent = word.meaning;
  fragment.querySelector('[data-role="example"]').textContent = word.example;
  fragment.querySelector('[data-role="exampleKr"]').textContent = word.exampleKr;
  meaning.classList.toggle("is-hidden", !meaningVisible);

  fragment.querySelector('[data-action="speak-word"]').addEventListener("click", () => {
    speakJapanese(`${word.word}。${word.reading}`);
  });
  fragment.querySelector('[data-action="speak-example"]').addEventListener("click", () => {
    speakJapanese(word.example);
  });
  fragment.querySelector('[data-action="toggle-meaning"]').addEventListener("click", () => {
    meaningVisible = !meaningVisible;
    render();
  });
  fragment.querySelectorAll("[data-rate]").forEach((button) => {
    button.addEventListener("click", () => rateWord(word, button.dataset.rate));
  });

  container.append(fragment);
}

function rateWord(word, status) {
  const day = selectedDay();
  const previous = ratingOf(word) || {};
  const nextStreak = status === "know" ? (previous.streak || 0) + 1 : 0;
  const interval = reviewIntervals[clamp(nextStreak - 1, 0, reviewIntervals.length - 1)];
  const dueDay =
    status === "know"
      ? clamp(day + interval, 1, DAYS_IN_PROGRAM)
      : status === "unsure"
        ? clamp(day + 1, 1, DAYS_IN_PROGRAM)
        : day;

  state.ratings[word.id] = {
    firstDay: previous.firstDay || day,
    lastReviewedDay: day,
    lastReviewedAt: Date.now(),
    status,
    streak: nextStreak,
    dueDay,
    reviewCount: (previous.reviewCount || 0) + 1,
    mistakes: (previous.mistakes || 0) + (status === "unknown" ? 1 : 0)
  };
  state.history = [
    ...state.history.slice(-399),
    { id: word.id, day, status, at: new Date().toISOString() }
  ];
  meaningVisible = false;
  saveState();
  render();
}

function renderSummary() {
  const day = selectedDay();
  const learned = Object.values(state.ratings).filter((rating) => rating.status === "know").length;
  const due = dueReviewWords(day).length;
  const left = activeView === "review" ? reviewQueue().length : todayQueue().length;
  const percent = Math.round((day / DAYS_IN_PROGRAM) * 100);

  els.dayTitle.textContent = `Day ${day}`;
  els.leftCount.textContent = String(left);
  els.knownCount.textContent = String(learned);
  els.dueCount.textContent = String(due);
  els.programLabel.textContent = `총 ${WORDS.length}단어 · 90일`;
  els.percentLabel.textContent = `${percent}%`;
  els.programMeter.style.width = `${percent}%`;
  els.prevDay.disabled = day <= 1;
  els.nextDay.disabled = day >= DAYS_IN_PROGRAM;
}

function renderNotice() {
  const day = selectedDay();
  if (!isCumulativeReviewDay(day)) {
    els.cycleNotice.hidden = true;
    els.cycleNotice.textContent = "";
    return;
  }

  els.cycleNotice.hidden = false;
  els.cycleNotice.textContent = "오늘은 누적 복습일입니다. 최근 단어와 헷갈린 단어가 함께 나옵니다.";
}

function renderTabs() {
  els.tabButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === activeView);
  });
  els.panels.forEach((panel) => {
    panel.classList.toggle("is-active", panel.dataset.panel === activeView);
  });
}

function renderKanji() {
  const kanjiList = allKanji();
  const current = kanjiList.includes(state.selectedKanji) ? state.selectedKanji : kanjiList[0] || "日";
  const linkedWords = wordsWithKanji(current);
  state.selectedKanji = current;

  els.kanjiBig.textContent = current;
  els.kanjiStrokeCount.textContent = STROKES[current] ? `${STROKES[current]}획` : "획수 데이터 없음";
  els.kanjiWordCount.textContent = `${linkedWords.length}개 단어`;

  els.strokeFallback.hidden = true;
  els.strokeImage.hidden = false;
  els.strokeImage.alt = `${current} 획순 그림`;
  els.strokeImage.src = kanjiSvgUrl(current);
  els.strokeImage.onerror = () => {
    els.strokeImage.hidden = true;
    els.strokeFallback.hidden = false;
  };

  els.kanjiChips.innerHTML = "";
  for (const kanji of kanjiList) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = kanji;
    button.classList.toggle("is-active", kanji === current);
    button.addEventListener("click", () => {
      state.selectedKanji = kanji;
      saveState();
      renderKanji();
    });
    els.kanjiChips.append(button);
  }

  els.kanjiWords.innerHTML = "";
  for (const word of linkedWords) {
    const row = document.createElement("div");
    row.className = "kanji-word-row";
    row.innerHTML = `
      <div>
        <strong>${word.word}</strong>
        <span>${word.reading} · ${word.meaning}</span>
      </div>
      <button class="small-speak" type="button" title="단어 듣기">▶</button>
    `;
    row.querySelector("button").addEventListener("click", () => speakJapanese(word.word));
    els.kanjiWords.append(row);
  }
}

function render() {
  renderTabs();
  renderSummary();
  renderNotice();
  renderCard(
    els.todayCard,
    todayQueue(),
    "오늘 학습 완료",
    "복습할 단어가 생기면 다시 이 화면에 나타납니다."
  );
  renderCard(
    els.reviewCard,
    reviewQueue(),
    "지금은 복습 카드가 없습니다",
    "헷갈려요 또는 몰라요를 누른 단어는 자동으로 다시 모입니다."
  );
  renderKanji();
}

els.tabButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeView = button.dataset.view;
    state.activeView = activeView;
    meaningVisible = false;
    saveState();
    render();
  });
});

els.prevDay.addEventListener("click", () => {
  state.selectedDay = clamp(selectedDay() - 1, 1, DAYS_IN_PROGRAM);
  meaningVisible = false;
  saveState();
  render();
});

els.nextDay.addEventListener("click", () => {
  state.selectedDay = clamp(selectedDay() + 1, 1, DAYS_IN_PROGRAM);
  meaningVisible = false;
  saveState();
  render();
});

els.todayButton.addEventListener("click", () => {
  state.selectedDay = dayFromStart();
  meaningVisible = false;
  saveState();
  render();
});

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = () => {};
}

if ("serviceWorker" in navigator && /^https?:$/.test(window.location.protocol)) {
  navigator.serviceWorker.register("./service-worker.js").catch(() => {});
}

render();
