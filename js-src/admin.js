// Админка. Права проверяет база: без роли admin она не отдаст ни одной цифры.

const shortDate = (iso) => date(iso, { month: "short", year: "numeric" });
const people = (n) => `${n} ${plural(n, "посетитель", "посетителя", "посетителей")}`;

// Опасное действие срабатывает со второго нажатия.
function sureButton(text, action) {
  let timer = 0;
  const ask = (sure) => {
    el.classList.toggle("sure", sure);
    el.textContent = sure ? "Точно?" : text;
    clearTimeout(timer);
    timer = sure ? setTimeout(() => ask(false), 3000) : 0;
  };
  const el = button(text, "text", () => {
    const sure = Boolean(timer);
    ask(!sure);
    if (sure) action(el);
  });
  return el;
}

function copyButton(text, label = "Скопировать", className = "pill ghost") {
  const el = button(label, className, async () => {
    try {
      await navigator.clipboard.writeText(text);
      el.textContent = "Скопировано";
    } catch {
      el.textContent = "Не вышло, выдели текст";
    }
    setTimeout(() => (el.textContent = label), 1600);
  });
  return el;
}

// ---------- Статистика ----------

function visitChart(days) {
  const most = Math.max(...days.map((d) => d.visitors), 1);
  const line = make("output");
  const tell = (d) => {
    line.textContent = `${date(d.day)}: ${people(d.visitors)}, ${d.opens} ${plural(d.opens, "открытие", "открытия", "открытий")}, ${d.joined} ${plural(d.joined, "регистрация", "регистрации", "регистраций")}`;
  };
  const last = days.at(-1);
  const bars = days.map((d) => {
    const bar = make("i");
    bar.style.height = `${d.visitors ? Math.max(2, (d.visitors / most) * 100) : 0}%`;
    const el = make("button", { type: "button" }, bar);
    el.setAttribute("aria-label", `${date(d.day)}: ${people(d.visitors)}`);
    el.addEventListener("pointerenter", () => tell(d));
    el.addEventListener("focus", () => tell(d));
    return el;
  });
  const plot = make("div", { className: "bars" }, ...bars);
  plot.addEventListener("pointerleave", () => tell(last));
  tell(last);
  const cells = (tag, values) => make("tr", {}, ...values.map((v) => make(tag, { textContent: v })));
  return make("div", { className: "box chart" }, line, plot,
    make("div", { className: "axis" }, make("span", { textContent: date(days[0].day) }), make("span", { textContent: "Сегодня" })),
    make("details", {}, make("summary", { textContent: "Показать таблицей" }),
      make("table", { className: "days" }, cells("th", ["День", "Посетители", "Открытия", "Регистрации"]),
        ...[...days].reverse().map((d) => cells("td", [date(d.day), d.visitors, d.opens, d.joined])))));
}

// ---------- Пользователи ----------

function userRow(user) {
  const output = error();
  const days = make("input", { type: "number", min: 1, max: 3650, value: 90 });
  const about = [`UID ${user.uid}`, `с ${shortDate(user.created)}`];
  if (user.seen) about.push(`был ${shortDate(user.seen)}`);
  if (user.beta) about.push(`бета до ${shortDate(user.beta)}`);
  if (user.beta11) about.push("бета 1.21.11: есть");
  about.push(user.hwid_at ? `привязан к ПК с ${shortDate(user.hwid_at)}` : "не привязан к ПК");
  const title = [user.name];
  if (ROLES[user.role]) title.push(make("span", { className: "badge", textContent: ROLES[user.role] }));
  if (user.blocked) title.push(make("span", { className: "badge", textContent: "Заблокирован" }));

  // Меняет пользователя и перерисовывает строку.
  const change = (el, action) => attempt(el, output, async () => {
    await action();
    const fresh = (await account.users(String(user.uid), 0)).users.find((u) => u.uid === user.uid);
    const next = userRow(fresh);
    line.replaceWith(next);
    next.querySelector("[aria-expanded]").click();
  });
  const edit = (el, action, value) => change(el, () => account.editUser(user.uid, action, value));
  const setFriend = (el, on) => change(el, () => account.setFriend(user.uid, on));

  const give = button("Выдать бету", "pill", () => edit(give, "beta", Number(days.value)));
  const actions = [make("label", {}, "Дней", days), give];
  if (user.beta) actions.push(sureButton("Забрать бету", (el) => edit(el, "no_beta")));
  const give11 = button("Выдать 1.21.11", "pill", () => edit(give11, "beta11"));
  actions.push(give11);
  if (user.beta11) actions.push(sureButton("Забрать 1.21.11", (el) => edit(el, "no_beta11")));
  if (user.hwid_at) actions.push(sureButton("Сбросить HWID", (el) => edit(el, "hwid")));
  if (user.role !== "admin") {
    actions.push(
      user.role === "friend" ? sureButton("Забрать Friend", (el) => setFriend(el, false)) : sureButton("Выдать Friend", (el) => setFriend(el, true)),
      sureButton("Сбросить пароль", (el) => attempt(el, output, async () => {
        const { password } = await account.editUser(user.uid, "password");
        output.replaceChildren(`Новый пароль для ${user.name}: `, make("code", { textContent: password }), " Он показывается один раз.");
      })),
      user.blocked ? button("Разблокировать", "text", (e) => edit(e.currentTarget, "unblock")) : sureButton("Заблокировать", (el) => edit(el, "block")),
    );
  }
  const manage = make("div", { className: "manage", hidden: true }, ...actions, output);
  const toggle = button("Управлять", "pill ghost", () => {
    manage.hidden = !manage.hidden;
    toggle.setAttribute("aria-expanded", String(!manage.hidden));
  });
  toggle.setAttribute("aria-expanded", "false");
  const line = row(title, about.join(", "), toggle, manage);
  line.classList.add("wrap");
  return line;
}

// ---------- Ключи ----------

function keyRow(key, output, reload) {
  const days = `${key.days} ${plural(key.days, "день", "дня", "дней")}`;
  const code = make("code", { textContent: key.code });
  if (key.used) return row(code, `${days}, активирован ${shortDate(key.used)}${key.user ? `: ${key.user}` : ""}`);
  return row(code, `${days}, свободен, создан ${shortDate(key.created)}`,
    sureButton("Удалить", (el) => attempt(el, output, async () => { await account.removeKey(key.code); await reload(); })),
    copyButton(key.code));
}

const adminTabs = {
  async ""() {
    const { users: total, beta, keys, days } = await account.stats();
    const number = (value, label) => make("div", {}, make("b", { textContent: value.toLocaleString("ru") }), make("small", { textContent: label }));
    return [
      group("Сейчас", make("div", { className: "numbers" },
        number(days.at(-1).visitors, "зашли сегодня"), number(total, "аккаунтов"), number(beta, "с бетой"), number(keys, "свободных ключей"))),
      group("Посетители за 30 дней", visitChart(days)),
      make("p", { className: "small", textContent: "Посетители считаются по IP-адресу, дни по Киеву." }),
    ];
  },

  async users() {
    const output = error();
    const list = make("div");
    const count = make("p", { className: "small" });
    const more = button("Показать ещё", "pill ghost", () => attempt(more, output, () => show(page + 1)));
    const submit = make("button", { className: "pill big", textContent: "Найти" });
    const form = make("form", { className: "box line", noValidate: true }, field("Ник или UID", { name: "search", autocomplete: "off", spellcheck: false, maxLength: 16 }), submit);
    let page = 0;
    const show = async (next) => {
      const { total, users: found } = await account.users(form.elements.search.value, next);
      page = next;
      if (!page) list.replaceChildren();
      list.append(...found.map(userRow));
      count.textContent = total ? `Найдено: ${total}` : "Никого не нашлось";
      more.hidden = (page + 1) * 30 >= total;
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      attempt(submit, output, () => show(0));
    });
    await show(0);
    return [group("Поиск", form, output), group("Пользователи", list, more, count)];
  },

  async keys() {
    const output = error();
    const fresh = make("div");
    const list = make("div");
    const reload = async () => {
      const keys = await account.keys();
      list.replaceChildren(...(keys.length ? keys.map((k) => keyRow(k, output, reload)) : [make("p", { className: "small", textContent: "Ключей пока нет." })]));
    };
    const submit = make("button", { className: "pill big", textContent: "Создать" });
    const form = make("form", { className: "box line", noValidate: true },
      field("Сколько ключей", { name: "count", type: "number", min: 1, max: 100, value: 1 }),
      field("На сколько дней", { name: "days", type: "number", min: 1, max: 3650, value: 90 }), submit);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      attempt(submit, output, async () => {
        const codes = await account.newKeys(Number(form.elements.count.value), Number(form.elements.days.value));
        fresh.replaceChildren(make("div", { className: "fresh" }, make("pre", { textContent: codes.join("\n") }),
          copyButton(codes.join("\n"), codes.length > 1 ? "Скопировать все" : "Скопировать", "pill")));
        await reload();
      });
    });
    await reload();
    return [group("Новые ключи", form, output, fresh), group("Все ключи", list)];
  },
};

async function showAdmin(tab) {
  const box = $("admin-body");
  box.replaceChildren();
  let content;
  try {
    if (!cloud) throw new AccountError("no_base");
    content = await (adminTabs[tab] ?? adminTabs[""])();
  } catch (e) {
    if (e.code === "signed_out") return void (location.hash = "#/login");
    if (!(e instanceof AccountError)) console.warn(e);
    content = [make("p", { className: "error", textContent: e instanceof AccountError ? e.message : "Что-то пошло не так. Обнови страницу" })];
  }
  // Пока грузилось, могли открыть другой раздел.
  if (location.hash.replace(/^#\/?/, "") === (tab ? `admin/${tab}` : "admin")) box.replaceChildren(...content);
}
