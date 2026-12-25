(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  if (RSVP_API.isDemo) {
    $("demo-note").hidden = false;
    $("email-field").hidden = true;
    $("email").required = false;
  }

  function showDash(show) {
    document.body.classList.remove("checking");
    $("login").hidden = show;
    $("dash").hidden = !show;
  }

  function logout(message) {
    RSVP_API.logout().catch(() => {});
    $("password").value = "";
    $("login-error").textContent = message || "";
    showDash(false);
  }

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-error").textContent = "";
    $("login-btn").disabled = true;
    $("login-btn").textContent = "Checking…";
    try {
      await RSVP_API.login($("email").value.trim(), $("password").value);
      showDash(true);
    } catch (err) {
      if (err instanceof RSVP_API.AuthError) {
        $("login-error").textContent =
          err.message === "NotAdmin" ? "This account isn't on the admin list." :
          err.message === "TooMany" ? "Too many attempts. Please wait a few minutes and try again." :
          "Incorrect email or password.";
      } else {
        $("login-error").textContent = "Couldn't reach the server. Please try again.";
      }
    } finally {
      $("login-btn").disabled = false;
      $("login-btn").textContent = "Enter";
    }
  });

  $("logout-btn").addEventListener("click", () => logout());

  RSVP_API.restore()
    .then((ok) => showDash(!!ok))
    .catch(() => showDash(false));
})();
