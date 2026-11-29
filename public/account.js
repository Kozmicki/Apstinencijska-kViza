const token = sessionStorage.getItem("token");
const message = document.querySelector("#account-message");

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${sessionStorage.getItem("token")}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Zahtjev nije uspio.");
    error.status = response.status;
    throw error;
  }
  return data;
}

async function init() {
  if (!token) {
    location.replace("/");
    return;
  }
  try {
    const { user } = await api("/api/auth/me");
    sessionStorage.setItem("user", JSON.stringify(user));
    document.querySelector("#account-username").textContent = user.username;
    const dashboard = document.querySelector("#account-dashboard");
    dashboard.href = user.role === "admin" ? "/admin.html" : "/player.html";
    dashboard.textContent = user.role === "admin" ? "Administracija" : "Moje igre";
  } catch (error) {
    if (error.status === 401) {
      sessionStorage.clear();
      location.replace("/");
      return;
    }
    message.textContent = error.message;
  }
}

document.querySelector("#password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  message.textContent = "";
  if (values.get("newPassword") !== values.get("confirmPassword")) {
    message.textContent = "Nove lozinke se ne podudaraju.";
    return;
  }
  try {
    await api("/api/auth/me/password", {
      method: "PATCH",
      body: JSON.stringify({
        currentPassword: values.get("currentPassword"),
        newPassword: values.get("newPassword"),
      }),
    });
    form.reset();
    message.textContent = "Lozinka je promijenjena.";
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#logout").addEventListener("click", () => {
  sessionStorage.clear();
  location.replace("/");
});

init();
