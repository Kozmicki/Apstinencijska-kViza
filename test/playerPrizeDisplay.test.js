const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

class Element {
  constructor() {
    this.children = [];
    this.textContent = "";
    this.dataset = {};
    this.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
  }
  append(...children) {
    this.children.push(...children);
    children.forEach((child) => { if (child) child.parentElement = this; });
  }
  replaceChildren(...children) { this.children = children; }
  addEventListener() {}
  setAttribute() {}
  get lastChild() { return this.children.at(-1); }
}

test("available, joined and completed games show each offered prize on a separate line", () => {
  const elements = new Map();
  const context = vm.createContext({
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, new Element());
        return elements.get(selector);
      },
      querySelectorAll: () => [],
      createElement: () => new Element(),
    },
    sessionStorage: { getItem: () => null },
    location: { replace() {} },
    Intl, Date, clearTimeout, setTimeout,
  });
  const source = fs.readFileSync(path.join(__dirname, "../public/player.js"), "utf8");
  vm.runInContext(source, context);
  context.game = {
    title: "Kviz", startsAt: "2099-01-01T10:00:00Z", endsAt: "2099-01-01T11:00:00Z",
    questionCount: 3, secondsPerQuestion: 30, entryFeeCents: 0, playerUrl: "/game.html",
    firstPrizeCents: 1250, secondPrize: "Knjiga", thirdPrize: "Majica", luckyLoserPrize: "Šalica",
    completed: false, score: 0, categories: [],
  };
  vm.runInContext("renderAvailableGames([game]); renderMyGames([game]); renderResults([{ ...game, completed: true, completedAt: '2026-01-01T00:00:00Z' }]);", context);
  for (const selector of ["#available-games", "#player-games", "#player-results"]) {
    const prizeElement = elements.get(selector).children[0].children.find((child) =>
      child.className === "game-prizes" && child.textContent.includes("Nagrade:"));
    const lines = prizeElement.textContent.split("\n");
    const heading = lines.indexOf("Nagrade:");
    assert.match(lines[heading + 1], /^1\. mjesto:.*12,50/);
    assert.equal(lines[heading + 2], "2. mjesto: Knjiga");
    assert.equal(lines[heading + 3], "3. mjesto: Majica");
    assert.equal(lines[heading + 4], "Lucky loser: Šalica");
  }
});

test("administrator game cards show each prize on a separate line", () => {
  const elements = new Map();
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    querySelectorAll: () => [],
    createElement: () => new Element(),
  };
  const context = vm.createContext({
    document,
    sessionStorage: { getItem: () => null },
    location: { origin: "http://localhost:3000" },
    bootstrap: { Modal: class {} },
    logout: new Element(),
    Intl, Date, clearTimeout, setTimeout,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/admin.js"), "utf8"), context);
  context.game = {
    id: "game1", code: "gamecode", title: "Kviz",
    startsAt: "2099-01-01T10:00:00Z", endsAt: "2099-01-01T11:00:00Z",
    questionCount: 3, secondsPerQuestion: 30, entryFeeCents: 0,
    firstPrizeCents: 1250, secondPrize: "Knjiga", thirdPrize: "Majica", luckyLoserPrize: "Šalica",
    participantCount: 0, activePaymentCount: 0, status: "scheduled", categories: [], playerUrl: "/game.html",
  };
  vm.runInContext("renderGames([game])", context);
  const details = elements.get("#game-list").children[0].children.find((child) => child.className === "game-prizes");
  const lines = details.textContent.split("\n");
  const heading = lines.indexOf("Nagrade:");
  assert.match(lines[heading + 1], /^1\..*12,50/);
  assert.equal(lines[heading + 2], "2. Knjiga");
  assert.equal(lines[heading + 3], "3. Majica");
  assert.equal(lines[heading + 4], "Lucky loser: Šalica");
});

test("game page displays prizes on separate lines", async () => {
  const elements = new Map();
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
  };
  const game = {
    title: "Kviz", startsAt: "2099-01-01T10:00:00Z", endsAt: "2099-01-01T11:00:00Z",
    questionCount: 3, secondsPerQuestion: 30, entryFeeCents: 0,
    firstPrizeCents: 1250, secondPrize: "Knjiga", thirdPrize: "Majica", luckyLoserPrize: "Šalica",
    categories: [],
  };
  const context = vm.createContext({
    document,
    sessionStorage: { getItem: () => "token", setItem() {} },
    location: { search: "?code=gamecode" },
    fetch: async (url) => ({
      ok: true,
      json: async () => url === "/api/auth/me"
        ? { user: { role: "player", username: "Ana" } }
        : url.endsWith("/entry")
          ? { joined: false, completed: false, expired: false, paymentStatus: "unpaid" }
          : { game },
    }),
    window: { setTimeout() {} },
    setTimeout() {}, clearTimeout() {}, clearInterval() {},
    Intl, Date, URLSearchParams,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/game.js"), "utf8"), context);
  await new Promise(setImmediate);
  const lines = elements.get("#game-meta").textContent.split("\n");
  const heading = lines.indexOf("Nagrade:");
  assert.match(lines[heading + 1], /^1\. mjesto:.*12,50/);
  assert.equal(lines[heading + 2], "2. mjesto: Knjiga");
  assert.equal(lines[heading + 3], "3. mjesto: Majica");
  assert.equal(lines[heading + 4], "Lucky loser: Šalica");
});

test("prize containers preserve line breaks in the browser", () => {
  const css = fs.readFileSync(path.join(__dirname, "../public/styles.css"), "utf8");
  assert.match(css, /\.game-prizes,\s*#game-meta\s*\{\s*white-space:\s*pre-line;/);
});

test("the player page no longer offers Stripe account linking", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/player.html"), "utf8");
  const script = fs.readFileSync(path.join(__dirname, "../public/player.js"), "utf8");
  assert.doesNotMatch(html, /id="connect-(?:account|message)"/);
  assert.doesNotMatch(script, /\/api\/auth\/me\/connect/);
});
