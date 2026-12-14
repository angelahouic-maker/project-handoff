export function renderSignupName(container, {profile, rpc, reload, esc}) {
  const saved = Boolean(profile.name);
  container.innerHTML = `<section class="panel" aria-labelledby="signup-name-title" style="max-width: 36rem">
    <h1 id="signup-name-title">填寫基本資料</h1>
    <p class="muted" role="status">${saved
      ? "姓名已送出，請等候管理員開通。開通前仍可修改。"
      : "請填寫工作台要顯示的姓名，送出後由管理員開通。"}</p>
    <form class="stack" id="signup-name-form">
      <label for="signup-name">姓名</label>
      <input id="signup-name" name="name" autocomplete="name" maxlength="80"
        required value="${esc(profile.name)}">
      <p class="form-error" role="alert" hidden></p>
      <div><button class="button primary" type="submit">${saved ? "更新姓名" : "送出申請"}</button></div>
    </form>
  </section>`;

  const form = container.querySelector("#signup-name-form");
  const button = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector('[role="alert"]');
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;

    const name = form.elements.name.value.trim();
    if (!name) {
      feedback.textContent = "請填寫姓名。";
      feedback.hidden = false;
      return;
    }

    button.disabled = true;
    feedback.hidden = true;
    try {
      await rpc("handoff_signup_name", {p_name: name});
      await reload();
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}
