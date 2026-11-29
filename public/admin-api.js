const token = sessionStorage.getItem("token");
const navbar = document.querySelector("#admin-api-navbar");
const content = document.querySelector("#admin-api-content");
const message = document.querySelector("#admin-api-message");
const resourceSelect = document.querySelector("#json-resource");
const gameField = document.querySelector("#json-game-field");
const gameSelect = document.querySelector("#json-game");
const jsonStatus = document.querySelector("#json-status");
const jsonOutput = document.querySelector("#json-output");
const copyButton = document.querySelector("#copy-json");
const requestEndpointSelect = document.querySelector("#api-request-endpoint");
const requestParameterField = document.querySelector("#api-request-param-field");
const requestParameterLabel = document.querySelector("#api-request-param-label");
const requestParameter = document.querySelector("#api-request-param");
const requestBodyField = document.querySelector("#api-request-body-field");
const requestBody = document.querySelector("#api-request-body");
const requestStatus = document.querySelector("#api-request-status");
const requestOutput = document.querySelector("#api-request-output");
const sendRequestButton = document.querySelector("#send-api-request");
let lastJson = "";

const requestDefinitions = {
  me: { method: "GET", path: "/api/auth/me" },
  questions: { method: "GET", path: "/api/admin/questions" },
  "create-question": {
    method: "POST",
    path: "/api/admin/questions",
    body: { text: "", categories: [], choices: ["", "", "", ""], correctIndex: 0 },
  },
  "update-question": {
    method: "PATCH",
    path: "/api/admin/questions/:id",
    parameterLabel: "ID pitanja",
    body: { text: "", categories: [], choices: ["", "", "", ""], correctIndex: 0 },
  },
  "delete-question": {
    method: "DELETE",
    path: "/api/admin/questions/:id",
    parameterLabel: "ID pitanja",
  },
  users: { method: "GET", path: "/api/admin/users" },
  "global-winners": { method: "GET", path: "/api/admin/winners" },
  "create-user": {
    method: "POST",
    path: "/api/admin/users",
    body: { username: "", password: "", role: "player" },
  },
  "update-user": {
    method: "PATCH",
    path: "/api/admin/users/:id",
    parameterLabel: "ID korisnika",
    body: { active: true },
  },
  "delete-user": {
    method: "DELETE",
    path: "/api/admin/users/:id",
    parameterLabel: "ID korisnika",
  },
  games: { method: "GET", path: "/api/admin/games" },
  "create-game": {
    method: "POST",
    path: "/api/admin/games",
    body: {
      title: "",
      startsAt: "",
      questionCount: 10,
      secondsPerQuestion: 40,
      entryFeeCents: 0,
      firstPrizeCents: 0,
      secondPrize: "",
      thirdPrize: "",
      luckyLoserPrize: "",
      categories: [],
    },
  },
  "update-game": {
    method: "PATCH",
    path: "/api/admin/games/:id",
    parameterLabel: "ID igre",
    body: { categories: [], questionCount: 10, entryFeeCents: 0, firstPrizeCents: 0, secondPrize: "", thirdPrize: "", luckyLoserPrize: "" },
  },
  "delete-game": {
    method: "DELETE",
    path: "/api/admin/games/:id",
    parameterLabel: "ID igre",
  },
  winners: {
    method: "GET",
    path: "/api/admin/games/:code/winners",
    parameterLabel: "Kod igre",
  },
};

async function api(url) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${sessionStorage.getItem("token")}` },
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "API zahtjev nije uspio.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function resourceUrl() {
  switch (resourceSelect.value) {
    case "me":
      return "/api/auth/me";
    case "questions":
      return "/api/admin/questions";
    case "games":
      return "/api/admin/games";
    case "users":
      return "/api/admin/users";
    case "global-winners":
      return "/api/admin/winners";
    case "winners":
      return `/api/admin/games/${encodeURIComponent(gameSelect.value)}/winners`;
    case "leaderboard":
      return `/api/games/${encodeURIComponent(gameSelect.value)}/leaderboard`;
    default:
      throw new Error("Odaberite podržani JSON resurs.");
  }
}

function updateGameSelector() {
  gameField.classList.toggle("hidden", !["winners", "leaderboard"].includes(resourceSelect.value));
}

function updateRequestForm() {
  const definition = requestDefinitions[requestEndpointSelect.value];
  const hasParameter = Boolean(definition.parameterLabel);
  const hasBody = Boolean(definition.body);
  requestParameterField.classList.toggle("hidden", !hasParameter);
  requestBodyField.classList.toggle("hidden", !hasBody);
  requestParameter.required = hasParameter;
  requestParameterLabel.textContent = definition.parameterLabel || "ID ili kod";
  requestParameter.placeholder = hasParameter ? "Unesite vrijednost iz API podataka" : "";
  requestBody.value = hasBody ? JSON.stringify(definition.body, null, 2) : "";
}

async function loadJson() {
  jsonStatus.textContent = "";
  copyButton.disabled = true;
  if (["winners", "leaderboard"].includes(resourceSelect.value) && !gameSelect.value) {
    jsonStatus.textContent = "Najprije odaberite igru.";
    return;
  }

  jsonStatus.textContent = "Učitavanje...";
  try {
    const data = await api(resourceUrl());
    lastJson = JSON.stringify(data, null, 2);
    jsonOutput.textContent = lastJson;
    copyButton.disabled = false;
    jsonStatus.textContent = "JSON je učitan.";
  } catch (error) {
    jsonStatus.textContent = error.message;
    if (error.status === 401 || error.status === 403) {
      sessionStorage.clear();
      location.replace("/");
    }
  }
}

async function executeApiRequest(event) {
  event.preventDefault();
  const definition = requestDefinitions[requestEndpointSelect.value];
  let url = definition.path;
  if (definition.parameterLabel) {
    const value = requestParameter.value.trim();
    if (!value) {
      requestStatus.textContent = `Unesite vrijednost za: ${definition.parameterLabel}.`;
      return;
    }
    url = url.replace(/:(?:id|code)/, encodeURIComponent(value));
  }

  let body;
  if (definition.body) {
    try {
      body = JSON.parse(requestBody.value);
    } catch (error) {
      requestStatus.textContent = `JSON tijelo nije valjano: ${error.message}`;
      return;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      requestStatus.textContent = "JSON tijelo mora biti objekt.";
      return;
    }
  }
  if (definition.method === "DELETE" && !confirm(`Potvrditi ${definition.method} zahtjev na ${url}?`)) return;

  requestStatus.textContent = "Slanje zahtjeva...";
  sendRequestButton.disabled = true;
  try {
    const response = await fetch(url, {
      method: definition.method,
      headers: {
        Authorization: `Bearer ${sessionStorage.getItem("token")}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const responseText = await response.text();
    let responseBody = responseText;
    if (responseText) {
      try {
        responseBody = JSON.parse(responseText);
      } catch {
        responseBody = responseText;
      }
    } else {
      responseBody = null;
    }
    requestOutput.textContent = JSON.stringify({
      status: response.status,
      statusText: response.statusText,
      ok: response.ok,
      response: responseBody,
    }, null, 2);
    requestStatus.textContent = response.ok
      ? `Zahtjev je uspješan (HTTP ${response.status}).`
      : `Zahtjev nije uspio (HTTP ${response.status}): ${responseBody?.error || response.statusText}`;
    if (response.status === 401 || response.status === 403) {
      sessionStorage.clear();
      location.replace("/");
    }
  } catch (error) {
    requestStatus.textContent = `API zahtjev nije uspio: ${error.message}`;
  } finally {
    sendRequestButton.disabled = false;
  }
}

async function initialize() {
  if (!token) {
    location.replace("/");
    return;
  }

  try {
    const { user } = await api("/api/auth/me");
    if (user.role !== "admin") {
      location.replace(user.role === "player" ? "/player.html" : "/");
      return;
    }
    sessionStorage.setItem("user", JSON.stringify(user));
    document.querySelector("#admin-api-identity").textContent = `Prijavljen: ${user.username}`;
    document.querySelector("#api-base-url").textContent = `${location.origin}/api`;
    navbar.classList.remove("hidden");
    content.classList.remove("hidden");
    message.textContent = "";

    const { games } = await api("/api/admin/games");
    gameSelect.replaceChildren();
    for (const game of games) {
      const option = document.createElement("option");
      option.value = game.code;
      option.textContent = `${game.title} · ${game.code}`;
      gameSelect.append(option);
    }
    if (!games.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "Nema kreiranih igara";
      gameSelect.append(option);
    }
    updateGameSelector();
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      sessionStorage.clear();
      location.replace("/");
      return;
    }
    message.textContent = error.message;
  }
}

resourceSelect.addEventListener("change", updateGameSelector);
requestEndpointSelect.addEventListener("change", updateRequestForm);
document.querySelector("#api-request-form").addEventListener("submit", executeApiRequest);
document.querySelector("#load-json").addEventListener("click", loadJson);
copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(lastJson);
    jsonStatus.textContent = "JSON je kopiran u međuspremnik.";
  } catch (error) {
    jsonStatus.textContent = `Kopiranje nije uspjelo: ${error.message}`;
  }
});
document.querySelector("#admin-api-logout").addEventListener("click", () => {
  sessionStorage.clear();
  location.replace("/");
});

updateRequestForm();
initialize();
