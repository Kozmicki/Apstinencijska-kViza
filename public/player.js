const token = sessionStorage.getItem("token");
const message = document.querySelector("#player-message");
const list = document.querySelector("#player-games");
const availableMessage = document.querySelector("#available-message");
const availableList = document.querySelector("#available-games");
const resultsMessage = document.querySelector("#results-message");
const resultsList = document.querySelector("#player-results");
let gamesRefreshTimer;
const GAMES_REFRESH_INTERVAL_MS = 15_000;

function showMessage(text) {
  message.textContent = text;
}

function setPlayerView(name) {
  document.querySelectorAll("[data-player-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.playerPanel !== name);
  });
  document.querySelectorAll("[data-player-view]").forEach((link) => {
    link.classList.toggle("active", link.dataset.playerView === name);
  });
  const nav = document.querySelector("#player-nav");
  if (nav.classList.contains("show")) bootstrap.Collapse.getOrCreateInstance(nav).hide();
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${sessionStorage.getItem("token")}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Zahtjev nije uspio.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function appendGameCard(target, game, action) {
  const card = document.createElement("article");
  card.className = "game-card";
  const title = document.createElement("h3");
  title.textContent = game.title;
  const details = document.createElement("p");
  const started = Date.now() >= new Date(game.startsAt).getTime();
  details.textContent = `${started ? "U tijeku" : "Počinje"} ${new Date(game.startsAt).toLocaleString("hr-HR")} · Završava ${new Date(game.endsAt).toLocaleTimeString("hr-HR")} · ${game.questionCount} pitanja · ${game.secondsPerQuestion} s po odgovoru`;
  const categories = document.createElement("p");
  const categoryNames = (game.categories || [])
    .map((category) => category === "__uncategorized__" ? "Bez kategorije" : category);
  categories.textContent = `Kategorije: ${categoryNames.join(", ") || "Sve kategorije"}`;
  const link = document.createElement("a");
  link.className = "action-link";
  link.href = game.playerUrl;
  link.textContent = action.text;
  if (action.onClick) {
    link.href = "#";
    link.addEventListener("click", async (event) => {
      event.preventDefault();
      await action.onClick(game);
    });
  }
  card.append(title, details, categories, link);
  if (action.canLeave) {
    const leaveButton = document.createElement("button");
    leaveButton.type = "button";
    leaveButton.className = "btn btn-sm btn-outline-danger ms-2";
    leaveButton.textContent = "Odjavi se";
    leaveButton.addEventListener("click", async () => {
      if (!confirm(`Odjaviti se iz igre „${game.title}”? Vaš rezultat bit će uklonjen.`)) return;
      try {
        await api(`/api/games/${encodeURIComponent(game.code)}/join`, { method: "DELETE" });
        await refreshGames();
        availableMessage.textContent = `Odjavljeni ste iz igre „${game.title}”.`;
      } catch (error) {
        showMessage(error.message);
      }
    });
    card.append(leaveButton);
  }
  target.append(card);
}

function renderMyGames(games) {
  list.replaceChildren();
  const activeGames = games.filter((game) => !game.completed);
  if (!activeGames.length) {
    showMessage("Još niste prijavljeni ni u jednu igru.");
    return;
  }

  showMessage("");
  for (const game of activeGames) {
    appendGameCard(list, game, { text: "Otvori igru", canLeave: true });
  }
}

function renderResults(games) {
  resultsList.replaceChildren();
  const completedGames = games.filter((game) => game.completed);
  if (!completedGames.length) {
    resultsMessage.textContent = "Još nemate završenih kvizova.";
    return;
  }

  resultsMessage.textContent = "";
  for (const game of completedGames) {
    const card = document.createElement("article");
    card.className = "game-card";
    const title = document.createElement("h3");
    title.textContent = game.title;
    const result = document.createElement("p");
    result.textContent = `Rezultat: ${game.score}/${game.questionCount} · Završeno ${new Date(game.completedAt).toLocaleString("hr-HR")}`;
    const link = document.createElement("a");
    link.className = "action-link";
    link.href = game.playerUrl;
    link.textContent = "Pogledaj rezultat";
    card.append(title, result, link);
    resultsList.append(card);
  }
}

function renderAvailableGames(games) {
  availableList.replaceChildren();
  if (!games.length) {
    availableMessage.textContent = "Trenutačno nema igara za prijavu. Igre na koje ste već prijavljeni nalaze se pod „Moje igre”; novi kvizovi će se pojaviti automatski.";
    return;
  }

  availableMessage.textContent = "Možete se prijaviti i nakon početka. Vrijeme za svaki odgovor postavlja administrator.";
  for (const game of games) {
    appendGameCard(availableList, game, {
      text: "Prijavi se u igru",
      onClick: async (selectedGame) => {
        try {
          await api(`/api/games/${encodeURIComponent(selectedGame.code)}/join`, {
            method: "POST",
            body: {},
          });
          location.href = selectedGame.playerUrl;
        } catch (error) {
          availableMessage.textContent = error.message;
          await refreshGames();
        }
      },
    });
  }
}

function scheduleGamesRefresh(games) {
  clearTimeout(gamesRefreshTimer);
  const now = Date.now();
  const transitions = games
    .flatMap((game) => [new Date(game.startsAt).getTime(), new Date(game.endsAt).getTime()])
    .filter((timestamp) => timestamp > now);
  const untilTransition = transitions.length
    ? Math.min(...transitions) - now + 100
    : GAMES_REFRESH_INTERVAL_MS;
  const delay = Math.max(100, Math.min(GAMES_REFRESH_INTERVAL_MS, untilTransition));
  gamesRefreshTimer = window.setTimeout(async () => {
    try {
      await refreshGames();
    } catch (error) {
      availableMessage.textContent = `Popis igara nije moguće osvježiti: ${error.message}`;
      scheduleGamesRefresh(games);
    }
  }, delay);
}

async function refreshGames() {
  const [{ games: mine }, { games: available }] = await Promise.all([
    api("/api/games/mine"),
    api("/api/games/available"),
  ]);
  renderMyGames(mine);
  renderResults(mine);
  renderAvailableGames(available);
  scheduleGamesRefresh([...mine, ...available]);
}

async function init() {
  if (!token) {
    location.replace("/");
    return;
  }

  try {
    const { user } = await api("/api/auth/me");
    sessionStorage.setItem("user", JSON.stringify(user));
    if (user.role === "admin") {
      location.replace("/admin.html");
      return;
    }
    if (user.role !== "player") {
      sessionStorage.clear();
      location.replace("/");
      return;
    }
    document.querySelector("#welcome").textContent = `Bok, ${user.username}!`;
    document.querySelector("#player-identity").textContent = `Prijavljen: ${user.username}`;
    await refreshGames();
  } catch (error) {
    if (error.status === 401) {
      sessionStorage.clear();
      location.replace("/");
      return;
    }
    showMessage(error.message);
  }
}

document.querySelector("#logout").addEventListener("click", () => {
  sessionStorage.clear();
  location.replace("/");
});

document.querySelectorAll("[data-player-view]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    setPlayerView(link.dataset.playerView);
  });
});

init();
