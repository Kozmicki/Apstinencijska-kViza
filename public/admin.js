const token = sessionStorage.getItem("token");
const loginView = document.querySelector("#admin-login");
const dashboard = document.querySelector("#dashboard");
const navbar = document.querySelector("#admin-navbar");
const notice = document.querySelector("#notice");
const startInput = document.querySelector('[name="startsAt"]');
const editorElement = document.querySelector("#edit-modal");
const editor = new bootstrap.Modal(editorElement);
let editContext = null;
let gameStatusRefreshTimer;
let availableQuestionCount = 0;
let questionBank = [];
let categoryOptions = [];
let categoryOptionsLoaded = false;
let gameCategorySelectionTouched = false;
let exportCategorySelectionTouched = false;
let winnerResults = [];
let winnerGameCount = 0;
let winnerRequestId = 0;
let selectedWinnerCategories = new Set();
const UNCATEGORIZED_CATEGORY = "__uncategorized__";
startInput.min = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function showMessage(text) {
  notice.textContent = text;
}

function setSession() {
  loginView.classList.add("hidden");
  dashboard.classList.remove("hidden");
  navbar.classList.remove("hidden");
  const user = JSON.parse(sessionStorage.getItem("user") || "null");
  document.querySelector("#admin-identity").textContent = user ? `Prijavljen: ${user.username}` : "";
}

function setAdminView(name) {
  document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.adminPanel !== name);
  });
  document.querySelectorAll("[data-admin-view]").forEach((link) => {
    link.classList.toggle("active", link.dataset.adminView === name);
  });
  const nav = document.querySelector("#admin-nav");
  if (nav.classList.contains("show")) bootstrap.Collapse.getOrCreateInstance(nav).hide();
}

function formatGameDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (!minutes) return `${remainingSeconds} sekundi`;
  return remainingSeconds ? `${minutes} min ${remainingSeconds} s` : `${minutes} min`;
}

function addCategoryEditor(container, initialCategories = [], { allowEmptyCategories = false } = {}) {
  const editor = document.createElement("div");
  editor.className = "category-editor";
  const label = document.createElement("label");
  label.textContent = "Kategorije pitanja (odaberite postojeću ili upišite novu)";
  const input = document.createElement("input");
  input.setAttribute("list", "category-suggestions");
  input.maxLength = 50;
  input.placeholder = "npr. Povijest";
  label.append(input);

  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className = "btn btn-sm btn-outline-light";
  addButton.textContent = "Dodaj kategoriju";
  const entry = document.createElement("div");
  entry.className = "category-entry";
  entry.append(label, addButton);

  let noCategoryCheckbox;
  if (allowEmptyCategories) {
    const noCategoryLabel = document.createElement("label");
    noCategoryLabel.className = "category-option";
    noCategoryCheckbox = document.createElement("input");
    noCategoryCheckbox.type = "checkbox";
    const noCategoryText = document.createElement("span");
    noCategoryText.textContent = "Bez kategorije";
    noCategoryLabel.append(noCategoryCheckbox, noCategoryText);
    noCategoryCheckbox.addEventListener("change", () => {
      if (noCategoryCheckbox.checked) {
        selected = [];
      } else if (!selected.length) {
        noCategoryCheckbox.checked = true;
        return;
      }
      error.textContent = "";
      render();
    });
  }

  const tags = document.createElement("div");
  tags.className = "category-tags";
  const existingLabel = document.createElement("p");
  existingLabel.className = "category-suggestions-label";
  existingLabel.textContent = "Postojeće kategorije — odaberite jednu ili više:";
  const existingCategories = document.createElement("div");
  existingCategories.className = "category-suggestions";
  const error = document.createElement("p");
  error.className = "message";
  error.setAttribute("role", "status");
  editor.append(entry);
  if (noCategoryCheckbox) editor.append(noCategoryCheckbox.parentElement);
  editor.append(existingLabel, existingCategories, tags, error);
  container.append(editor);

  let selected = [];
  function render() {
    if (noCategoryCheckbox) noCategoryCheckbox.checked = selected.length === 0;
    tags.replaceChildren();
    for (const category of selected) {
      const tag = document.createElement("span");
      tag.className = "category-tag";
      const name = document.createElement("span");
      name.textContent = category;
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "btn btn-sm btn-outline-light";
      removeButton.textContent = "×";
      removeButton.setAttribute("aria-label", `Ukloni kategoriju ${category}`);
      removeButton.addEventListener("click", () => {
        selected = selected.filter((item) => item !== category);
        render();
      });
      tag.append(name, removeButton);
      tags.append(tag);
    }

    const suggestions = categoryOptions.filter((option) => option.value !== UNCATEGORIZED_CATEGORY);
    existingLabel.classList.toggle("hidden", suggestions.length === 0);
    existingCategories.classList.toggle("hidden", suggestions.length === 0);
    existingCategories.replaceChildren();
    for (const option of suggestions) {
      const isSelected = selected.includes(option.value);
      const button = document.createElement("button");
      button.type = "button";
      button.className = `category-suggestion${isSelected ? " is-selected" : ""}`;
      button.textContent = option.label;
      button.setAttribute("aria-pressed", String(isSelected));
      button.addEventListener("click", () => {
        selected = isSelected
          ? selected.filter((item) => item !== option.value)
          : [...selected, option.value];
        error.textContent = "";
        render();
      });
      existingCategories.append(button);
    }
  }

  function add(value = input.value) {
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 50) {
      error.textContent = "Naziv kategorije mora imati 1-50 znakova.";
      return;
    }
    const known = categoryOptions.find((option) =>
      option.value !== UNCATEGORIZED_CATEGORY &&
      option.value.toLocaleLowerCase("hr-HR") === trimmed.toLocaleLowerCase("hr-HR"));
    const category = known?.value || trimmed;
    if (!selected.some((item) => item.toLocaleLowerCase("hr-HR") === category.toLocaleLowerCase("hr-HR"))) {
      selected.push(category);
    }
    input.value = "";
    error.textContent = "";
    render();
  }

  addButton.addEventListener("click", () => add());
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  });
  for (const category of initialCategories) add(category);
  render();

  return {
    getSelected: () => [...selected],
    refresh: render,
    setSelected(categories) {
      selected = [];
      for (const category of categories) add(category);
      input.value = "";
      error.textContent = "";
      render();
    },
    setError(message) {
      error.textContent = message;
    },
  };
}

function getSelectedCategories(form) {
  return Array.from(form.querySelectorAll('input[name="categories"]:checked'), (input) => input.value);
}

function countQuestionsInCategories(categories) {
  const selected = new Set(categories);
  return questionBank.filter((question) => {
    const questionCategories = question.categories?.length
      ? question.categories
      : [UNCATEGORIZED_CATEGORY];
    return questionCategories.some((category) => selected.has(category));
  }).length;
}

function updateExportQuestionLimit() {
  const form = document.querySelector("#question-export-form");
  const countInput = document.querySelector("#question-export-count");
  const button = form.querySelector('button[type="submit"]');
  const selectedCategories = getSelectedCategories(form);
  const matchingQuestionCount = selectedCategories.length
    ? countQuestionsInCategories(selectedCategories)
    : 0;
  countInput.max = String(Math.max(matchingQuestionCount, 1));
  button.disabled = matchingQuestionCount === 0;
  if (matchingQuestionCount && (!Number(countInput.value) || Number(countInput.value) > matchingQuestionCount)) {
    countInput.value = String(Math.min(10, matchingQuestionCount));
  }
}

function renderGameCategoryOptions(container, selectedCategories, onChange) {
  container.replaceChildren();
  if (!categoryOptions.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Najprije dodajte pitanja s kategorijama.";
    container.append(empty);
    return;
  }
  for (const option of categoryOptions) {
    const label = document.createElement("label");
    label.className = "category-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "categories";
    checkbox.value = option.value;
    checkbox.checked = selectedCategories.includes(option.value);
    checkbox.defaultChecked = checkbox.checked;
    checkbox.addEventListener("change", onChange);
    const name = document.createElement("span");
    name.textContent = option.label;
    label.append(checkbox, name);
    container.append(label);
  }
}

function refreshCategoryOptions(questions) {
  questionBank = questions;
  const names = new Map();
  let hasUncategorized = false;
  for (const question of questions) {
    if (!question.categories?.length) {
      hasUncategorized = true;
      continue;
    }
    for (const category of question.categories) {
      const key = category.toLocaleLowerCase("hr-HR");
      if (!names.has(key)) names.set(key, category);
    }
  }
  categoryOptions = [
    ...(hasUncategorized ? [{ value: UNCATEGORIZED_CATEGORY, label: "Bez kategorije" }] : []),
    ...Array.from(names.values())
      .sort((a, b) => a.localeCompare(b, "hr"))
      .map((category) => ({ value: category, label: category })),
  ];
  questionCategoryEditor.refresh();

  const suggestions = document.querySelector("#category-suggestions");
  suggestions.replaceChildren();
  for (const option of categoryOptions) {
    if (option.value === UNCATEGORIZED_CATEGORY) continue;
    const suggestion = document.createElement("option");
    suggestion.value = option.value;
    suggestions.append(suggestion);
  }

  const exportForm = document.querySelector("#question-export-form");
  const previousExportCategories = getSelectedCategories(exportForm);
  const exportAvailableValues = new Set(categoryOptions.map((option) => option.value));
  const selectedExportCategories = exportCategorySelectionTouched
    ? previousExportCategories.filter((category) => exportAvailableValues.has(category))
    : categoryOptions.map((option) => option.value);
  renderGameCategoryOptions(
    document.querySelector("#export-category-options"),
    selectedExportCategories,
    () => {
      exportCategorySelectionTouched = true;
      updateExportQuestionLimit();
    },
  );
  updateExportQuestionLimit();

  const form = document.querySelector("#game-form");
  const previous = getSelectedCategories(form);
  const availableValues = new Set(categoryOptions.map((option) => option.value));
  const selected = categoryOptionsLoaded && gameCategorySelectionTouched
    ? previous.filter((category) => availableValues.has(category))
    : [];
  renderGameCategoryOptions(
    document.querySelector("#game-category-options"),
    selected,
    () => {
      gameCategorySelectionTouched = true;
      updateGameDurationPreview(form);
    },
  );
  categoryOptionsLoaded = true;
  updateGameDurationPreview(form);
}

function updateGameDurationPreview(form) {
  const preview = form.querySelector(".game-duration-preview");
  if (!preview) return;

  const requestedCount = Number(form.querySelector('[name="questionCount"]').value);
  const secondsPerQuestion = Number(form.querySelector('[name="secondsPerQuestion"]').value);
  if (!Number.isInteger(requestedCount) || requestedCount < 1 || !Number.isInteger(secondsPerQuestion) || secondsPerQuestion < 5 || secondsPerQuestion > 600) {
    preview.textContent = "Unesite broj pitanja i sekunde po pitanju za izračun trajanja.";
    return;
  }
  if (!availableQuestionCount) {
    preview.textContent = "Trajanje se ne može izračunati dok u bazi nema pitanja.";
    return;
  }

  const categoryInputs = form.querySelectorAll('input[name="categories"]');
  const selectedCategories = getSelectedCategories(form);
  const matchingQuestionCount = categoryInputs.length && selectedCategories.length
    ? countQuestionsInCategories(selectedCategories)
    : availableQuestionCount;
  if (!matchingQuestionCount) {
    preview.textContent = "U odabranim kategorijama nema pitanja.";
    return;
  }
  const actualCount = Math.min(requestedCount, matchingQuestionCount);
  const duration = formatGameDuration(actualCount * secondsPerQuestion);
  preview.textContent = requestedCount > actualCount
    ? `Trajanje se računa za ${actualCount} pitanja dostupnih u odabranim kategorijama: ${actualCount} × ${secondsPerQuestion} s = ${duration}.`
    : `Trajanje: ${actualCount} pitanja u odabranim kategorijama × ${secondsPerQuestion} s = ${duration}.`;
}

const questionCategoryEditor = addCategoryEditor(
  document.querySelector("#question-categories"),
  [],
  { allowEmptyCategories: true },
);

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${sessionStorage.getItem("token")}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Zahtjev nije uspio.");
  return data;
}

function appendAction(item, text, callback, destructive = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = destructive ? "btn btn-sm btn-outline-danger" : "btn btn-sm btn-outline-light";
  button.textContent = text;
  button.addEventListener("click", callback);
  item.append(button);
}

async function loadQuestions() {
  const { questions } = await api("/api/admin/questions");
  const list = document.querySelector("#question-list");
  availableQuestionCount = questions.length;
  refreshCategoryOptions(questions);
  list.replaceChildren();
  document.querySelector("#question-count").textContent = `(${questions.length})`;
  if (!questions.length) {
    const empty = document.createElement("li");
    empty.textContent = "Baza pitanja je prazna.";
    list.append(empty);
    return;
  }

  for (const question of questions) {
    const item = document.createElement("li");
    const text = document.createElement("span");
    const categories = question.categories?.length ? question.categories.join(", ") : "Bez kategorije";
    text.textContent = `${question.text} · ${categories}`;
    const actions = document.createElement("div");
    actions.className = "item-actions";
    item.append(text);
    appendAction(actions, "Uredi", () => openEditor("question", question));
    appendAction(actions, "Ukloni", async () => {
      if (!confirm("Obrisati pitanje iz baze? Već kreirane igre ostaju nepromijenjene.")) return;
      try {
        await api(`/api/admin/questions/${question._id}`, { method: "DELETE" });
        await refreshDashboard();
        showMessage("Pitanje je obrisano.");
      } catch (error) {
        showMessage(error.message);
      }
    }, true);
    item.append(actions);
    list.append(item);
  }
}

function renderGames(games) {
  const list = document.querySelector("#game-list");
  list.replaceChildren();
  if (!games.length) {
    list.textContent = "Još nema kreiranih igara.";
    return;
  }
  for (const game of games) {
    const card = document.createElement("article");
    card.className = "game-card";
    card.dataset.gameCode = game.code;
    const title = document.createElement("h3");
    title.textContent = game.title;
    const details = document.createElement("p");
    details.className = "game-prizes";
    details.textContent = `Početak ${new Date(game.startsAt).toLocaleString("hr-HR")} · završetak ${new Date(game.endsAt).toLocaleString("hr-HR")} · ${game.questionCount} pitanja · ${game.secondsPerQuestion} s po pitanju`;
    details.textContent += ` · Kotizacija ${new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" }).format((game.entryFeeCents || 0) / 100)}`;
    details.textContent += `\nNagrade:\n1. ${formatEntryFeeForAdmin(game.firstPrizeCents || 0)}\n2. ${game.secondPrize || "—"}\n3. ${game.thirdPrize || "—"}`;
    if (game.luckyLoserPrize) details.textContent += `\nLucky loser: ${game.luckyLoserPrize}`;
    const categories = document.createElement("p");
    categories.textContent = `Kategorije: ${(game.categories || []).map((category) => category === UNCATEGORIZED_CATEGORY ? "Bez kategorije" : category).join(", ") || "Sve kategorije"}`;
    const status = document.createElement("p");
    status.className = "game-status";
    const code = document.createElement("p");
    code.className = "game-code";
    code.textContent = `Kod igre: ${game.code}`;
    const link = document.createElement("a");
    link.href = `${location.origin}${game.playerUrl}`;
    link.textContent = link.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    card.append(title, details, categories, status, code, link);
    appendGameRanking(card, game);
    if (game.prizeSettlementStatus && game.status === "completed") appendPrizeDetails(card, game);

    const actions = document.createElement("div");
    actions.className = "game-actions";
    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "btn btn-sm btn-outline-light";
    copyButton.textContent = "Kopiraj poveznicu";
    copyButton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(link.href);
        showMessage(`Poveznica za igru „${game.title}” je kopirana.`);
      } catch (error) {
        showMessage(`Kopiranje nije uspjelo: ${error.message}`);
      }
    });
    actions.append(copyButton);

    const canEdit = new Date(game.startsAt).getTime() > Date.now() &&
      game.participantCount === 0 &&
      game.activePaymentCount === 0;
    const canDelete = (game.status === "completed" && game.activePaymentCount === 0 && !game.prizeSettlementStatus) || canEdit;
    status.textContent = game.status === "completed"
      ? "Igra je završena"
      : game.status === "scheduled"
        ? `${game.participantCount ? `${game.participantCount} prijavljenih · ` : ""}Prijave otvorene`
        : game.participantCount
          ? `${game.participantCount} prijavljenih · Igra je u tijeku`
          : "Igra je u tijeku";
    appendAction(actions, "Uredi", () => openEditor("game", game));
    actions.lastChild.disabled = !canEdit;
    actions.lastChild.title = canEdit ? "" : "Igra se ne može mijenjati nakon početka, prijave igrača ili početka naplate.";
    appendAction(actions, "Ukloni", async () => {
      const confirmation = game.status === "completed"
        ? `Obrisati završenu igru „${game.title}”? S njom će se obrisati i svi rezultati.`
        : `Obrisati igru „${game.title}”?`;
      if (!confirm(confirmation)) return;
      try {
        await api(`/api/admin/games/${game.id}`, { method: "DELETE" });
        await refreshDashboard();
        showMessage("Igra je obrisana.");
      } catch (error) {
        showMessage(error.message);
      }
    }, true);
    actions.lastChild.disabled = !canDelete;
    actions.lastChild.title = canDelete ? "" : "Brisanje nije dostupno uz aktivne naplate ili evidenciju nagrada.";
    card.append(actions);
    list.append(card);
  }
}

function appendPrizeDetails(card, game) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Nagrade i isplate";
  const content = document.createElement("div");
  details.append(summary, content);
  async function loadPrizes() {
    content.textContent = "Učitavanje nagrada…";
    try {
      const { status, awards, luckyStatus, luckyCandidates } = await api(`/api/admin/games/${encodeURIComponent(game.code)}/prizes`);
      content.replaceChildren();
      if (status === "waiting") {
        content.textContent = "Obračun nagrada čeka obradu.";
        return;
      }
      if (luckyStatus === "pending") {
        const prompt = document.createElement("p");
        prompt.textContent = "Odaberite Lucky losera među izjednačenim kandidatima:";
        content.append(prompt);
        for (const candidate of luckyCandidates) {
          const row = document.createElement("p");
          row.textContent = `${candidate.username} · ${candidate.answered} odgovorenih pitanja `;
          appendAction(row, "Odaberi", async () => {
            if (!confirm(`Dodijeliti Lucky loser nagradu igraču ${candidate.username}?`)) return;
            try {
              await api(`/api/admin/games/${game.id}/prizes/lucky-loser`, {
                method: "POST", body: JSON.stringify({ userId: candidate.userId }),
              });
              await loadPrizes();
            } catch (error) {
              showMessage(error.message);
            }
          });
          content.append(row);
        }
      } else if (luckyStatus === "unavailable") {
        const note = document.createElement("p");
        note.textContent = "Lucky loser nije dodijeljen: nema barem dva prihvatljiva igrača.";
        content.append(note);
      }
      if (!awards.length && luckyStatus !== "pending" && luckyStatus !== "unavailable") {
        content.textContent = "Nema nagrađenih igrača.";
      }
      const labels = {
        queued: "u obradi",
        processing: "Stripe prijenos u obradi — ne isplaćivati ručno",
        transferred: "preneseno na Stripe račun; bankovna isplata ovisi o Stripeu",
        manual: "čeka ručnu isplatu",
        manual_paid: "ručna isplata potvrđena",
        review: "potrebna provjera Stripea — ne isplaćivati ponovno bez provjere",
      };
      for (const award of awards) {
        const row = document.createElement("p");
        const prize = award.kind === "cash" ? formatEntryFeeForAdmin(award.amountCents) : award.description;
        const label = award.kind !== "cash" && award.status === "manual"
          ? "čeka uručenje"
          : award.kind !== "cash" && award.status === "manual_paid"
            ? "uručenje potvrđeno"
            : labels[award.status] || "status nepoznat";
        const place = award.kind === "lucky" ? "Lucky loser" : `${award.rank}. mjesto`;
        row.textContent = `${place} · ${award.username} · ${prize} · ${label}`;
        if (award.status === "manual") {
          appendAction(row, award.kind === "cash" ? "Potvrdi ručnu isplatu" : "Potvrdi uručenje", async () => {
            if (!confirm(award.kind === "cash"
              ? `Potvrditi da je ${award.username} ručno isplaćeno ${prize}?`
              : `Potvrditi da je ${award.username} uručena nagrada „${prize}”?`)) return;
            try {
              await api(`/api/admin/games/${game.id}/prizes/${award.id}/manual-paid`, { method: "POST" });
              row.textContent = `${place} · ${award.username} · ${prize} · ${award.kind === "cash" ? "ručna isplata potvrđena" : "uručenje potvrđeno"}`;
            } catch (error) {
              showMessage(error.message);
            }
          });
        } else if (award.status === "review" && award.failureCode === "balance_insufficient") {
          appendAction(row, "Ponovi nakon nadoplate Stripe stanja", async () => {
            if (!confirm("Ponovno pokrenuti prijenos nakon nadoplate Stripe stanja?")) return;
            try {
              await api(`/api/admin/games/${game.id}/prizes/${award.id}/retry`, { method: "POST" });
              row.textContent = `${award.rank}. ${award.username} · ${prize} · prijenos čeka ponovnu obradu`;
            } catch (error) {
              showMessage(error.message);
            }
          });
        }
        content.append(row);
      }
    } catch (error) {
      content.textContent = `Nagrade nije moguće učitati: ${error.message}`;
    }
  }
  details.addEventListener("toggle", () => { if (details.open) loadPrizes(); });
  card.append(details);
}

function formatEntryFeeForAdmin(amountCents) {
  return new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" }).format(amountCents / 100);
}

function appendGameRanking(card, game) {
  const ranking = document.createElement("details");
  ranking.className = "game-ranking";
  const summary = document.createElement("summary");
  summary.textContent = "Pobjednici i rang-lista";
  const content = document.createElement("div");
  content.className = "ranking-content";
  ranking.append(summary, content);

  let loaded = false;
  ranking.addEventListener("toggle", async () => {
    if (!ranking.open || loaded) return;
    loaded = true;
    content.textContent = "Učitavanje rang-liste…";
    try {
      const { leaderboard } = await api(`/api/games/${encodeURIComponent(game.code)}/leaderboard`);
      if (!leaderboard.length) {
        content.textContent = "Još nema prijavljenih igrača.";
        return;
      }

      const completed = leaderboard.filter((entry) => entry.completed);
      const winningScore = completed.reduce((highest, entry) => Math.max(highest, entry.score), -1);
      const list = document.createElement("ul");
      list.className = "ranking-list ranking-numbered";
      leaderboard.forEach((entry) => {
        const row = document.createElement("li");
        const winner = completed.length > 0 && entry.completed && entry.score === winningScore;
        if (winner) row.classList.add("winner");
        const status = winner ? "Pobjednik" : entry.completed ? "Završio" : "U tijeku";
        row.textContent = `${entry.rank}. ${entry.username} — ${entry.score}/${entry.questionCount} · ${status}`;
        list.append(row);
      });
      content.replaceChildren(list);
    } catch (error) {
      loaded = false;
      content.textContent = `Rang-lista se nije mogla učitati: ${error.message}`;
    }
  });

  card.append(ranking);
}

async function loadGames() {
  const { games } = await api("/api/admin/games");
  renderGames(games);
  scheduleGameStatusRefresh(games);
  return games;
}

function scheduleGameStatusRefresh(games) {
  clearTimeout(gameStatusRefreshTimer);
  const now = Date.now();
  const transitions = games
    .flatMap((game) => [new Date(game.startsAt).getTime(), new Date(game.endsAt).getTime()])
    .filter((timestamp) => timestamp > now);
  if (!transitions.length) return;

  const nextTransition = transitions.reduce((earliest, timestamp) => Math.min(earliest, timestamp), Infinity);
  gameStatusRefreshTimer = window.setTimeout(
    () => refreshDashboard(),
    Math.min(nextTransition - now + 100, 2_147_483_647),
  );
}

async function loadUsers() {
  const { users } = await api("/api/admin/users");
  const list = document.querySelector("#user-list");
  list.replaceChildren();
  document.querySelector("#user-count").textContent = `(${users.length})`;
  if (!users.length) {
    const empty = document.createElement("li");
    empty.textContent = "Još nema kreiranih korisnika.";
    list.append(empty);
    return;
  }
  for (const user of users) {
    const item = document.createElement("li");
    const description = document.createElement("span");
    description.textContent = `${user.username} · ${user.role === "admin" ? "Administrator" : "Igrač"} · ${user.active ? "Aktivan" : "Deaktiviran"}`;
    const actions = document.createElement("div");
    actions.className = "item-actions";
    item.append(description);
    appendAction(actions, "Uredi", () => openEditor("user", user));
    if (user.role === "player") {
      appendAction(actions, "Ukloni", async () => {
        if (!confirm(`Ukloniti igrača „${user.username}”? Uklonit će se i sve njegove prijave i rezultati.`)) return;
        try {
          await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: "DELETE" });
          await refreshDashboard();
          showMessage(`Igrač „${user.username}” je uklonjen.`);
        } catch (error) {
          showMessage(error.message);
        }
      }, true);
    }
    item.append(actions);
    list.append(item);
  }
}

function renderWinnerCategoryFilters(categories) {
  const fieldset = document.querySelector("#winner-category-filter");
  const container = document.querySelector("#winner-category-options");
  const options = categories
    .map((category) => ({
      value: category,
      label: category === UNCATEGORIZED_CATEGORY ? "Bez kategorije" : category,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "hr"));
  fieldset.classList.toggle("hidden", options.length === 0);
  container.replaceChildren();
  const availableValues = new Set(options.map((option) => option.value));
  selectedWinnerCategories = new Set(
    Array.from(selectedWinnerCategories).filter((category) => availableValues.has(category)),
  );
  for (const option of options) {
    const label = document.createElement("label");
    label.className = "category-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedWinnerCategories.has(option.value);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedWinnerCategories.add(option.value);
      else selectedWinnerCategories.delete(option.value);
      loadWinnerRanking().catch((error) => {
        document.querySelector("#winners-list").textContent = `Poredak nije moguće učitati: ${error.message}`;
      });
    });
    const name = document.createElement("span");
    name.textContent = option.label;
    label.append(checkbox, name);
    container.append(label);
  }
}

function openGameHistory(gameCode, gameTitle) {
  setAdminView("games");
  const gameCard = Array.from(document.querySelectorAll("#game-list .game-card"))
    .find((item) => item.dataset.gameCode === gameCode);
  if (!gameCard) {
    showMessage(`Povijest igre „${gameTitle}” nije dostupna.`);
    return;
  }
  const ranking = gameCard.querySelector(".game-ranking");
  if (ranking && !ranking.open) ranking.open = true;
  gameCard.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderWinnerResults() {
  const list = document.querySelector("#winners-list");
  list.replaceChildren();
  if (!winnerGameCount) {
    list.textContent = "Nema kreiranih igara.";
    return;
  }
  if (!winnerResults.length) {
    list.textContent = "Još nema završenih pokušaja u odabranim kategorijama.";
    return;
  }
  const card = document.createElement("article");
  card.className = "game-card";
  const title = document.createElement("h3");
  title.textContent = "Globalni poredak";
  const description = document.createElement("p");
  const categoryLabel = selectedWinnerCategories.size
    ? Array.from(selectedWinnerCategories)
      .map((category) => category === UNCATEGORIZED_CATEGORY ? "Bez kategorije" : category)
      .join(", ")
    : "sve kategorije";
  description.textContent = `Završeni pokušaji · ${winnerResults.length} rezultata · ${categoryLabel} · poredano po broju točnih odgovora`;
  const ranking = document.createElement("ul");
  ranking.className = "ranking-list ranking-numbered";
  for (const player of winnerResults) {
    const row = document.createElement("li");
    row.className = "global-ranking-row";
    if (player.rank === 1) row.classList.add("winner");
    const result = document.createElement("span");
    result.textContent = `${player.rank}. ${player.username} — ${player.score}/${player.questionCount}${player.rank === 1 ? " · Pobjednik" : ""}`;
    const historyLink = document.createElement("a");
    historyLink.className = "winner-game-title";
    historyLink.href = "#games";
    historyLink.textContent = player.gameTitle;
    historyLink.setAttribute("aria-label", `Otvori povijest igre ${player.gameTitle}`);
    historyLink.addEventListener("click", (event) => {
      event.preventDefault();
      openGameHistory(player.gameCode, player.gameTitle);
    });
    row.append(result, historyLink);
    ranking.append(row);
  }
  card.append(title, description, ranking);
  list.append(card);
}

async function loadWinnerRanking() {
  const query = new URLSearchParams();
  for (const category of selectedWinnerCategories) query.append("categories", category);
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : "";
  const requestId = ++winnerRequestId;
  try {
    const { ranking, categories } = await api(`/api/admin/winners${suffix}`);
    if (requestId !== winnerRequestId) return;
    renderWinnerCategoryFilters(categories);
    winnerResults = ranking;
    renderWinnerResults();
  } catch (error) {
    if (requestId === winnerRequestId) throw error;
  }
}

async function loadWinners(games) {
  winnerRequestId += 1;
  winnerGameCount = games.length;
  if (!games.length) {
    renderWinnerCategoryFilters([]);
    winnerResults = [];
    renderWinnerResults();
    return;
  }
  await loadWinnerRanking();
}

async function refreshDashboard() {
  try {
    const [games] = await Promise.all([loadGames(), loadQuestions(), loadUsers()]);
    await loadWinners(games);
  } catch (error) {
    showMessage(error.message);
  }
}

function addEditorField(container, labelText, name, value, type = "text", options = {}) {
  const label = document.createElement("label");
  label.textContent = labelText;
  let input;
  if (type === "textarea") {
    input = document.createElement("textarea");
    input.rows = 3;
  } else if (type === "select") {
    input = document.createElement("select");
    for (const option of options.values) {
      const element = document.createElement("option");
      element.value = option.value;
      element.textContent = option.label;
      input.append(element);
    }
  } else {
    input = document.createElement("input");
    input.type = type;
  }
  input.name = name;
  input.value = value ?? "";
  if (options.required) input.required = true;
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);
  if (options.maxLength !== undefined) input.maxLength = options.maxLength;
  label.append(input);
  container.append(label);
}

function localDateTimeValue(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function openEditor(type, record) {
  const fields = document.querySelector("#edit-fields");
  fields.replaceChildren();
  document.querySelector("#edit-error").textContent = "";
  editContext = { type, record };
  const form = document.querySelector("#edit-form");

  if (type === "question") {
    document.querySelector("#edit-modal-title").textContent = "Uredi pitanje";
    addEditorField(fields, "Pitanje", "text", record.text, "textarea", { required: true, maxLength: 1000 });
    record.choices.forEach((choice, index) => addEditorField(fields, `Odgovor ${"ABCD"[index]}`, `choice${index}`, choice, "text", { required: true, maxLength: 300 }));
    addEditorField(fields, "Točan odgovor", "correctIndex", record.correctIndex, "select", {
      values: ["A", "B", "C", "D"].map((label, value) => ({ label, value: String(value) })),
    });
    editContext.categoryEditor = addCategoryEditor(fields, record.categories || [], { allowEmptyCategories: true });
  } else if (type === "game") {
    document.querySelector("#edit-modal-title").textContent = "Uredi igru";
    addEditorField(fields, "Naziv igre", "title", record.title, "text", { required: true, maxLength: 120 });
    addEditorField(fields, "Početak igre", "startsAt", localDateTimeValue(record.startsAt), "datetime-local", { required: true });
    addEditorField(fields, "Broj pitanja (odabir iz baze)", "questionCount", record.questionCount, "number", { required: true, min: 1 });
    addEditorField(fields, "Vrijeme za odgovor po pitanju (sekunde)", "secondsPerQuestion", record.secondsPerQuestion, "number", { required: true, min: 5, max: 600 });
    addEditorField(fields, "Kotizacija po igraču (EUR)", "entryFee", ((record.entryFeeCents || 0) / 100).toFixed(2), "number", { required: true, min: 0, max: 999999.99, step: 0.01 });
    addEditorField(fields, "Nagrada za 1. mjesto (EUR)", "prize1", ((record.firstPrizeCents || 0) / 100).toFixed(2), "number", { required: true, min: 0, max: 999999.99, step: 0.01 });
    addEditorField(fields, "Nagrada za 2. mjesto", "prize2", record.secondPrize || "", "text", { maxLength: 200 });
    addEditorField(fields, "Nagrada za 3. mjesto", "prize3", record.thirdPrize || "", "text", { maxLength: 200 });
    addEditorField(fields, "Lucky loser nagrada", "luckyLoserPrize", record.luckyLoserPrize || "", "text", { maxLength: 200 });
    const categoryPicker = document.createElement("fieldset");
    categoryPicker.className = "category-picker";
    const legend = document.createElement("legend");
    legend.textContent = "Kategorije pitanja";
    const help = document.createElement("p");
    help.className = "muted";
    help.textContent = "Odaberite kategorije iz kojih će se nasumično uzeti pitanja.";
    const options = document.createElement("div");
    options.className = "category-options";
    categoryPicker.append(legend, help, options);
    fields.append(categoryPicker);
    const selectedCategories = record.categories?.length
      ? record.categories
      : [];
    renderGameCategoryOptions(options, selectedCategories, () => updateGameDurationPreview(form));
    const preview = document.createElement("p");
    preview.className = "muted game-duration-preview";
    preview.setAttribute("role", "status");
    fields.append(preview);
    const updatePreview = () => updateGameDurationPreview(form);
    fields.querySelector('[name="questionCount"]').addEventListener("input", updatePreview);
    fields.querySelector('[name="secondsPerQuestion"]').addEventListener("input", updatePreview);
    updatePreview();
    addEditorField(fields, "Prijavljenih igrača", "participantCount", record.participantCount, "text");
    fields.querySelector('[name="participantCount"]').disabled = true;
  } else {
    document.querySelector("#edit-modal-title").textContent = "Uredi korisnika";
    addEditorField(fields, "Korisničko ime", "username", record.username, "text", { required: true, min: 3, maxLength: 40 });
    addEditorField(fields, "Nova lozinka (opcionalno)", "password", "", "password", { min: 8, maxLength: 128 });
    addEditorField(fields, "Uloga", "role", record.role, "select", {
      values: [{ label: "Igrač", value: "player" }, { label: "Administrator", value: "admin" }],
    });
    addEditorField(fields, "Status računa", "active", String(record.active), "select", {
      values: [{ label: "Aktivan", value: "true" }, { label: "Deaktiviran", value: "false" }],
    });
  }

  form.dataset.type = type;
  editor.show();
}

document.querySelectorAll("[data-admin-view]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    setAdminView(link.dataset.adminView);
  });
});

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = form.querySelector(".message");
  status.textContent = "";
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Prijava nije uspjela.");
    sessionStorage.setItem("token", data.token);
    sessionStorage.setItem("user", JSON.stringify(data.user));
    if (data.user.role !== "admin") {
      location.href = "/player.html";
      return;
    }
    setSession();
    await refreshDashboard();
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelector("#question-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const categories = questionCategoryEditor.getSelected();
  try {
    await api("/api/admin/questions", {
      method: "POST",
      body: JSON.stringify({
        text: values.get("text"),
        categories,
        choices: [0, 1, 2, 3].map((index) => values.get(`choice${index}`)),
        correctIndex: Number(values.get("correctIndex")),
      }),
    });
    form.reset();
    questionCategoryEditor.setSelected([]);
    await refreshDashboard();
    showMessage("Pitanje je dodano.");
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#question-export-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = document.querySelector("#question-export-message");
  status.textContent = "";
  const count = Number(new FormData(form).get("count"));
  const categories = getSelectedCategories(form);
  if (!categories.length) {
    status.textContent = "Odaberite barem jednu kategoriju za izvoz.";
    return;
  }
  try {
    const query = new URLSearchParams({ count: String(count) });
    for (const category of categories) query.append("categories", category);
    const response = await fetch(`/api/admin/questions/export?${query}`, {
      headers: { Authorization: `Bearer ${sessionStorage.getItem("token")}` },
    });
    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || "Izvoz pitanja nije uspio.");
    }

    const exportedCount = response.headers.get("X-Exported-Question-Count");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = "apstinencijska-kviza-pitanja.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = `Preuzeto ${exportedCount} pitanja u CSV datoteci.`;
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelector("#game-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const categories = getSelectedCategories(form);
  try {
    const { game } = await api("/api/admin/games", {
      method: "POST",
      body: JSON.stringify({
        title: values.get("title"),
        startsAt: new Date(values.get("startsAt")).toISOString(),
        questionCount: Number(values.get("questionCount")),
        secondsPerQuestion: Number(values.get("secondsPerQuestion")),
        entryFeeCents: Math.round(Number(values.get("entryFee")) * 100),
        firstPrizeCents: Math.round(Number(values.get("prize1")) * 100),
        secondPrize: values.get("prize2"),
        thirdPrize: values.get("prize3"),
        luckyLoserPrize: values.get("luckyLoserPrize"),
        categories,
      }),
    });
    form.reset();
    gameCategorySelectionTouched = false;
    renderGameCategoryOptions(
      document.querySelector("#game-category-options"),
      [],
      () => {
        gameCategorySelectionTouched = true;
        updateGameDurationPreview(form);
      },
    );
    updateGameDurationPreview(form);
    startInput.min = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await refreshDashboard();
    showMessage(`Igra je kreirana. Poveznica: ${location.origin}${game.playerUrl}`);
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#game-form").addEventListener("input", (event) => {
  if (event.target.name === "questionCount" || event.target.name === "secondsPerQuestion") {
    updateGameDurationPreview(event.currentTarget);
  }
});

document.querySelector("#user-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  try {
    await api("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({
        username: values.get("username"),
        password: values.get("password"),
        role: values.get("role"),
      }),
    });
    form.reset();
    await refreshDashboard();
    showMessage("Korisnički račun je kreiran.");
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const body = {};
  const { type, record } = editContext;
  let url;
  try {
    if (type === "question") {
      url = `/api/admin/questions/${record._id}`;
      body.text = values.get("text");
        body.categories = editContext.categoryEditor.getSelected();
      body.choices = [0, 1, 2, 3].map((index) => values.get(`choice${index}`));
      body.correctIndex = Number(values.get("correctIndex"));
    } else if (type === "game") {
      url = `/api/admin/games/${record.id}`;
      body.title = values.get("title");
      body.startsAt = new Date(values.get("startsAt")).toISOString();
      body.questionCount = Number(values.get("questionCount"));
      body.secondsPerQuestion = Number(values.get("secondsPerQuestion"));
      body.entryFeeCents = Math.round(Number(values.get("entryFee")) * 100);
      body.firstPrizeCents = Math.round(Number(values.get("prize1")) * 100);
      body.secondPrize = values.get("prize2");
      body.thirdPrize = values.get("prize3");
      body.luckyLoserPrize = values.get("luckyLoserPrize");
      body.categories = getSelectedCategories(event.currentTarget);
    } else {
      url = `/api/admin/users/${record.id}`;
      body.username = values.get("username");
      body.password = values.get("password");
      body.role = values.get("role");
      body.active = values.get("active") === "true";
    }
    await api(url, { method: "PATCH", body: JSON.stringify(body) });
    editor.hide();
    await refreshDashboard();
    showMessage("Promjene su spremljene.");
  } catch (error) {
    document.querySelector("#edit-error").textContent = error.message;
  }
});

logout.addEventListener("click", () => {
  sessionStorage.clear();
  location.replace("/");
});

async function restoreAdminSession() {
  if (!token) return;
  try {
    const session = await api("/api/auth/me");
    sessionStorage.setItem("user", JSON.stringify(session.user));
    if (session.user.role !== "admin") {
      location.replace("/player.html");
      return;
    }
    setSession();
    await refreshDashboard();
  } catch {
    sessionStorage.clear();
  }
}

restoreAdminSession();
