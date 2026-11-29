const token = sessionStorage.getItem("token");
const code = new URLSearchParams(location.search).get("code");
const gameTitle = document.querySelector("#game-title");
const gameMessage = document.querySelector("#game-message");
const gameMeta = document.querySelector("#game-meta");
const joinButton = document.querySelector("#join-button");
const leaveButton = document.querySelector("#leave-game");
const gameView = document.querySelector("#game-view");
const playView = document.querySelector("#play-view");
const resultView = document.querySelector("#result-view");
const logout = document.querySelector("#logout");
const navbar = document.querySelector("#game-navbar");
let game;
let timerInterval;
let paymentCheckTimer;
let paymentCheckUntil = new URLSearchParams(location.search).get("payment") === "success"
  ? Date.now() + 60_000
  : 0;
const paymentReturnStatus = new URLSearchParams(location.search).get("payment");

function showGameMessage(text) {
  gameMessage.textContent = text;
}

function formatGameCategories() {
  const categories = (game.categories || [])
    .map((category) => category === "__uncategorized__" ? "Bez kategorije" : category);
  return categories.join(", ") || "Sve kategorije";
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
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

function requireLogin() {
  location.href = `/?code=${encodeURIComponent(code || "")}`;
}

function scheduleStartRefresh() {
  const untilStart = new Date(game.startsAt).getTime() - Date.now();
  if (untilStart <= 0) return;
  setTimeout(() => {
    if (Date.now() >= new Date(game.startsAt).getTime()) {
      refreshEntry();
    } else {
      scheduleStartRefresh();
    }
  }, Math.min(untilStart + 100, 2_147_483_647));
}

function scheduleEndRefresh() {
  const untilEnd = new Date(game.endsAt).getTime() - Date.now();
  if (untilEnd <= 0) return;
  setTimeout(() => {
    if (Date.now() >= new Date(game.endsAt).getTime()) {
      refreshEntry();
    } else {
      scheduleEndRefresh();
    }
  }, Math.min(untilEnd + 100, 2_147_483_647));
}

function schedulePaymentCheck() {
  clearTimeout(paymentCheckTimer);
  if (Date.now() >= paymentCheckUntil) {
    joinButton.textContent = "Provjeri ili nastavi uplatu";
    joinButton.classList.remove("hidden");
    showGameMessage("Uplata još nije potvrđena. Osvježite stranicu za provjeru statusa.");
    return;
  }
  paymentCheckTimer = window.setTimeout(refreshEntry, 2000);
}

async function refreshEntry() {
  try {
    const { joined, completed, expired, paymentStatus } = await api(`/api/games/${encodeURIComponent(code)}/entry`);
    joinButton.classList.add("hidden");
    leaveButton.classList.toggle("hidden", !joined || completed || expired);
    if (paymentStatus === "refund_pending" || paymentStatus === "refund_failed") {
      clearTimeout(paymentCheckTimer);
      leaveButton.classList.add("hidden");
      playView.classList.add("hidden");
      showGameMessage(paymentStatus === "refund_pending"
        ? "Povrat kotizacije je u obradi. Osvježite stranicu za provjeru statusa."
        : "Povrat kotizacije nije uspio. Obratite se administratoru.");
    } else if (completed) {
      clearTimeout(paymentCheckTimer);
      await showProgress(await api(`/api/games/${encodeURIComponent(code)}/play`));
    } else if (expired) {
      clearTimeout(paymentCheckTimer);
      showGameMessage(paymentStatus === "refunded"
        ? "Kviz je završio prije potvrde plaćanja; Stripe je izvršio povrat kotizacije."
        : paymentStatus === "refund_pending"
          ? "Kviz je završio prije potvrde plaćanja; Stripe obrađuje povrat kotizacije."
          : paymentStatus === "refund_failed"
            ? "Kviz je završio, a automatski povrat nije uspio. Obratite se administratoru."
            : "Ovaj kviz je završio i više nije dostupan.");
    } else if (paymentStatus === "refunded") {
      clearTimeout(paymentCheckTimer);
      playView.classList.add("hidden");
      joinButton.textContent = `Ponovno uplatite kotizaciju (${new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" }).format(game.entryFeeCents / 100)})`;
      joinButton.classList.remove("hidden");
      showGameMessage("Stripe je potvrdio povrat kotizacije. Za ponovnu prijavu potrebna je nova uplata.");
    } else if (!joined && paymentReturnStatus === "success") {
      showGameMessage(paymentStatus === "paid"
        ? "Uplata je potvrđena. Učitavanje vaše prijave…"
        : "Provjeravamo uplatu. Sudjelovanje će biti omogućeno čim Stripe potvrdi plaćanje.");
      schedulePaymentCheck();
    } else if (Date.now() < new Date(game.startsAt).getTime()) {
      if (joined) {
        clearTimeout(paymentCheckTimer);
        showGameMessage(`Prijavljeni ste. Igra automatski počinje ${new Date(game.startsAt).toLocaleString("hr-HR")}. Kategorije: ${formatGameCategories()}.`);
      } else {
        joinButton.textContent = game.entryFeeCents > 0
          ? `Uplatite kotizaciju (${new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" }).format(game.entryFeeCents / 100)})`
          : "Prijavi se u igru";
        joinButton.classList.remove("hidden");
        if (paymentReturnStatus === "cancelled") {
          showGameMessage("Uplata nije dovršena. Za sudjelovanje je potrebno uplatiti kotizaciju.");
        }
      }
    } else if (joined) {
      clearTimeout(paymentCheckTimer);
      await loadProgress();
    } else {
      joinButton.textContent = game.entryFeeCents > 0
        ? `Uplatite kotizaciju (${new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" }).format(game.entryFeeCents / 100)})`
        : "Prijavi se u igru";
      joinButton.classList.remove("hidden");
      showGameMessage(game.entryFeeCents > 0
        ? "Za sudjelovanje prvo je potrebno uplatiti kotizaciju."
        : `Igra je počela. Možete se priključiti i imati ${game.secondsPerQuestion} sekundi za svaki odgovor.`);
    }
  } catch (error) {
    if (error.status === 401) requireLogin();
    else showGameMessage(error.message);
  }
}

function showQuestion(progress) {
  playView.classList.remove("hidden");
  resultView.classList.add("hidden");
  document.querySelector("#question-position").textContent = `PITANJE ${progress.currentQuestion + 1} / ${progress.questionCount}`;
  const questionCategories = progress.question.categories?.length
    ? progress.question.categories
    : game.categories?.length ? game.categories : ["Bez kategorije"];
  document.querySelector("#question-categories").textContent = `Kategorije: ${questionCategories
    .map((category) => category === "__uncategorized__" ? "Bez kategorije" : category)
    .join(", ")}`;
  document.querySelector("#question-text").textContent = progress.question.text;
  document.querySelector("#score").textContent = `Točnih odgovora: ${progress.score}`;
  const choices = document.querySelector("#choices");
  choices.replaceChildren();
  progress.question.choices.forEach((choice, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "choice-button";
    button.textContent = choice;
    button.addEventListener("click", () => submitAnswer(index));
    choices.append(button);
  });
  runTimer(progress.deadline);
}

function runTimer(deadline) {
  clearInterval(timerInterval);
  const timer = document.querySelector("#timer");
  const tick = () => {
    const remaining = Math.max(0, Math.ceil((new Date(deadline).getTime() - Date.now()) / 1000));
    timer.textContent = `${remaining} s`;
    timer.classList.toggle("urgent", remaining <= 5);
    if (remaining === 0) {
      clearInterval(timerInterval);
      loadProgress();
    }
  };
  tick();
  timerInterval = setInterval(tick, 250);
}

async function showProgress(data) {
  const { progress } = data;
  if (!progress.completed) {
    showQuestion(progress);
    return;
  }
  clearInterval(timerInterval);
  gameView.classList.add("hidden");
  playView.classList.add("hidden");
  resultView.classList.remove("hidden");
  document.querySelector("#result-title").textContent = "Kviz je završen!";
  document.querySelector("#result-game-title").textContent = `Kviz: ${game.title}`;
  document.querySelector("#result-score").textContent = `Vaš rezultat: ${progress.score} / ${progress.questionCount}`;
  try {
    const { leaderboard } = await api(`/api/games/${encodeURIComponent(code)}/leaderboard`);
    const list = document.querySelector("#leaderboard");
    list.replaceChildren();
    leaderboard.forEach((entry) => {
      const item = document.createElement("li");
      item.textContent = `${entry.username} — ${entry.score}/${entry.questionCount}${entry.completed ? "" : " (u tijeku)"}`;
      list.append(item);
    });
  } catch (error) {
    document.querySelector("#leaderboard").textContent = error.message;
  }
}

async function loadProgress() {
  try {
    await showProgress(await api(`/api/games/${encodeURIComponent(code)}/play`));
  } catch (error) {
    document.querySelector("#play-message").textContent = error.message;
    showGameMessage(error.message);
  }
}

async function submitAnswer(selectedIndex) {
  const choices = document.querySelector("#choices");
  choices.querySelectorAll("button").forEach((button) => { button.disabled = true; });
  document.querySelector("#play-message").textContent = "";
  try {
    const data = await api(`/api/games/${encodeURIComponent(code)}/answer`, {
      method: "POST",
      body: JSON.stringify({ selectedIndex }),
    });
    await showProgress(data);
  } catch (error) {
    document.querySelector("#play-message").textContent = error.message;
    await loadProgress();
  }
}

joinButton.addEventListener("click", async () => {
  try {
    if (game.entryFeeCents > 0) {
      const { checkoutUrl, joined } = await api(`/api/games/${encodeURIComponent(code)}/payment`, { method: "POST", body: "{}" });
      if (joined) await refreshEntry();
      else location.href = checkoutUrl;
      return;
    }
    await api(`/api/games/${encodeURIComponent(code)}/join`, { method: "POST", body: "{}" });
    await refreshEntry();
  } catch (error) {
    showGameMessage(error.message);
  }
});

leaveButton.addEventListener("click", async () => {
  const refundNote = game.entryFeeCents > 0 ? " Bit će zatražen povrat cijele kotizacije." : "";
  if (!confirm(`Odjaviti se iz kviza? Vaš trenutačni rezultat bit će uklonjen.${refundNote}`)) return;
  try {
    const result = await api(`/api/games/${encodeURIComponent(code)}/join`, { method: "DELETE" });
    if (result?.refundStatus) {
      await refreshEntry();
    } else {
      location.href = "/player.html";
    }
  } catch (error) {
    playView.classList.add("hidden");
    showGameMessage(error.message);
  }
});

logout.addEventListener("click", () => {
  sessionStorage.clear();
  requireLogin();
});

async function init() {
  if (!code) {
    gameTitle.textContent = "Nedostaje poveznica igre";
    showGameMessage("Otvorite jedinstvenu poveznicu koju vam je poslao administrator.");
    return;
  }
  document.querySelector("#game-code").textContent = `Kod igre: ${code}`;
  try {
    if (!token) return requireLogin();
    const { user: activeUser } = await api("/api/auth/me");
    sessionStorage.setItem("user", JSON.stringify(activeUser));
    if (activeUser.role === "admin") return location.replace("/admin.html");
    if (activeUser.role !== "player") return requireLogin();
    navbar.classList.remove("hidden");
    document.querySelector("#game-identity").textContent = `Prijavljen: ${activeUser.username}`;
    const data = await api(`/api/games/${encodeURIComponent(code)}`);
    game = data.game;
    gameTitle.textContent = game.title;
    const entryFee = new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" })
      .format((game.entryFeeCents || 0) / 100);
    gameMeta.textContent = `${Date.now() < new Date(game.startsAt).getTime() ? "Početak" : "Počela"}: ${new Date(game.startsAt).toLocaleString("hr-HR")} · Završetak: ${new Date(game.endsAt).toLocaleString("hr-HR")} · ${game.questionCount} pitanja · ${game.secondsPerQuestion} sekundi po odgovoru · Kotizacija ${entryFee}`;
    const prizes = [];
    if (game.firstPrizeCents > 0) prizes.push(`1. mjesto: ${new Intl.NumberFormat("hr-HR", { style: "currency", currency: "EUR" }).format(game.firstPrizeCents / 100)}`);
    if (game.secondPrize) prizes.push(`2. mjesto: ${game.secondPrize}`);
    if (game.thirdPrize) prizes.push(`3. mjesto: ${game.thirdPrize}`);
    if (game.luckyLoserPrize) prizes.push(`Lucky loser: ${game.luckyLoserPrize}`);
    if (prizes.length) gameMeta.textContent += `\nNagrade:\n${prizes.join("\n")}`;
    if (Date.now() < new Date(game.startsAt).getTime()) {
      showGameMessage("Prijavite se sada ili nakon početka igre.");
    }
    logout.classList.remove("hidden");
    await refreshEntry();
    scheduleStartRefresh();
    scheduleEndRefresh();
  } catch (error) {
    if (error.status === 401) {
      sessionStorage.clear();
      return requireLogin();
    }
    showGameMessage(error.message);
  }
}

init();
