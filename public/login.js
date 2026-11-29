function routeForUser(user, code) {
  if (user.role === "admin") return "/admin.html";
  return code ? `/game.html?code=${encodeURIComponent(code)}` : "/player.html";
}

async function restoreSession() {
  const token = sessionStorage.getItem("token");
  if (!token) return;
  try {
    const response = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error("Prijava je istekla.");
    const { user } = await response.json();
    sessionStorage.setItem("user", JSON.stringify(user));
    const code = new URLSearchParams(location.search).get("code");
    location.replace(routeForUser(user, code));
  } catch {
    sessionStorage.clear();
  }
}

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.querySelector("#message");
  message.textContent = "";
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
    const code = new URLSearchParams(location.search).get("code");
    location.href = routeForUser(data.user, code);
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#register-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.querySelector("#register-message");
  message.textContent = "";
  const values = new FormData(form);
  if (values.get("password") !== values.get("confirmPassword")) {
    message.textContent = "Lozinke se ne podudaraju.";
    return;
  }

  try {
    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: values.get("username"), password: values.get("password") }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Registracija nije uspjela.");
    sessionStorage.setItem("token", data.token);
    sessionStorage.setItem("user", JSON.stringify(data.user));
    const code = new URLSearchParams(location.search).get("code");
    location.href = routeForUser(data.user, code);
  } catch (error) {
    message.textContent = error.message;
  }
});

restoreSession();
