// Куда ведёт «Скачать»: лоадер из последнего релиза на GitHub.
const DOWNLOAD_URL = "https://github.com/hopeclient/hopeclient.github.io/releases/latest/download/HopeLoader.exe";

const $ = (id) => document.getElementById(id);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const icon = (name) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
};
const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many;
};
const date = (iso, options) => new Date(iso).toLocaleDateString("ru", { day: "numeric", month: "long", ...options });

// Пока идёт действие, кнопка выключена. Ошибка показывается рядом.
async function attempt(button, output, action) {
  button.disabled = true;
  output.textContent = "";
  try {
    await action();
    output.classList.add("done");
    return true;
  } catch (error) {
    output.classList.remove("done");
    const known = error instanceof AccountError;
    if (!known) console.warn(error);
    output.textContent = known ? error.message : "Что-то пошло не так. Попробуй ещё раз";
    if (error.code === "signed_out") location.hash = "#/login";
    return false;
  } finally {
    button.disabled = false;
  }
}

document.documentElement.classList.add("js");

// ---------- Скачивание ----------

const linkDownload = (a) => Object.assign(a, { href: DOWNLOAD_URL });
all("[data-download]").forEach(linkDownload);

// Сборка для Friend лежит на сайте зашифрованной, кусками. Ключ база отдаёт только этой роли,
// поэтому файл собирается и открывается здесь, в браузере.
async function downloadSealed(getInfo, progress) {
  const { file, parts, size, name, key } = await getInfo();
  const sealed = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < parts; i++) {
    let response;
    try { response = await fetch(`files/${file}.${i}`); } catch { throw new AccountError("network"); }
    if (!response.ok) throw new AccountError("no_file");
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read().catch(() => { throw new AccountError("network"); });
      if (done) break;
      if (at + value.length > size) throw new AccountError("bad_file");
      sealed.set(value, at);
      at += value.length;
      progress(at / size);
    }
  }
  const bytes = Uint8Array.from(key.match(/../g), (b) => parseInt(b, 16));
  const aes = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.subarray(0, 12) }, aes, sealed.subarray(12, at));
  } catch { throw new AccountError("bad_file"); }
  const url = URL.createObjectURL(new Blob([plain], { type: "application/octet-stream" }));
  make("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---------- Фон ----------

// Без WebGL2 сайт остаётся рабочим, просто без живого фона.
let wings = null;
try {
  wings = new Wings($("wings"), $("finish"));
  const sky = new Sky($("sky-view"));
  const modes = all("[data-sky]");
  for (const b of modes) {
    b.addEventListener("click", () => {
      sky.choose(b.dataset.sky);
      for (const other of modes) other.setAttribute("aria-pressed", String(other === b));
    });
  }
} catch (error) {
  console.warn(error);
}

// ---------- Главная ----------

// Слова загораются по мере прокрутки.
const words = [];
for (const p of all("[data-light]")) {
  const parts = p.textContent.split(/( +)/);
  p.textContent = "";
  for (const part of parts) {
    if (!part.trim()) {
      p.append(part);
      continue;
    }
    const span = make("span", { textContent: part });
    p.append(span);
    words.push(span);
  }
}
const statement = document.querySelector(".statement");
function lightWords() {
  const r = statement.getBoundingClientRect();
  if (!r.height) return;
  const lit = still ? 1 : clamp((innerHeight * 0.82 - r.top) / (r.height * 0.86));
  words.forEach((w, i) => w.classList.toggle("on", i < lit * words.length));
}
addEventListener("scroll", lightWords, { passive: true });
addEventListener("resize", lightWords);

const seen = new IntersectionObserver((list) => {
  for (const e of list) if (e.isIntersecting) {
    e.target.classList.add("seen");
    seen.unobserve(e.target);
  }
}, { rootMargin: "0px 0px -8%" });
for (const el of all(".rise")) seen.observe(el);

// ---------- Меню ----------

function showAccount() {
  const name = account.name();
  const link = $("nav-account");
  link.textContent = name ? "Кабинет" : "Войти";
  link.href = name ? "#/cabinet" : "#/login";
  const button = $("bar-button");
  button.href = name ? "#/cabinet" : "#/register";
  button.classList.toggle("user", Boolean(name));
  button.replaceChildren(...(name ? [make("i", { textContent: name[0].toUpperCase() }), make("span", { textContent: name })] : ["Регистрация"]));
  for (const a of all("[data-guest]")) a.hidden = Boolean(name);
}

const burger = $("burger");
const openMenu = (open) => {
  burger.setAttribute("aria-expanded", String(open));
  $("nav").classList.toggle("open", open);
};
burger.addEventListener("click", () => openMenu(burger.getAttribute("aria-expanded") !== "true"));
document.addEventListener("click", (e) => { if (!e.target.closest(".bar")) openMenu(false); });

// ---------- Вход и регистрация ----------

const entry = $("entry-form");
const entryFields = entry.elements;
let entryMode = "login";

function showEntry(mode) {
  entryMode = mode;
  const login = mode === "login";
  $("entry-title").textContent = login ? "С возвращением" : "Добро пожаловать";
  $("entry-about").textContent = login ? "Войди, чтобы открыть кабинет." : "Аккаунт нужен, чтобы активировать бету и видеть свою подписку.";
  entry.querySelector("[type=submit] span").textContent = login ? "Войти" : "Создать аккаунт";
  entryFields.password.autocomplete = login ? "current-password" : "new-password";
  entryFields.password.value = "";
  entryFields.again.value = "";
  if (entryFields.email) entryFields.email.value = "";
  const resetForm = $("reset-form");
  if (resetForm) resetForm.hidden = true;
  entry.querySelector(".error").textContent = "";
  for (const el of all("[data-only]")) el.hidden = el.dataset.only !== mode;
  for (const a of all("[data-mode]")) a.toggleAttribute("aria-current", a.dataset.mode === mode);
  $("entry-local").hidden = cloud;
  measure();
}

function measure() {
  const p = entryFields.password.value;
  const score = !p ? 0 : p.length < 8 ? 1 : 2 + (p.length >= 12) + (/\d/.test(p) && /\D/.test(p) && /[^a-z0-9]/.test(p));
  all(".strength i").forEach((bar, i) => bar.classList.toggle("on", i < score));
}
entryFields.password.addEventListener("input", measure);

const eye = entry.querySelector(".secret button");
eye.addEventListener("click", () => {
  const show = entryFields.password.type === "password";
  entryFields.password.type = entryFields.again.type = show ? "text" : "password";
  eye.setAttribute("aria-pressed", String(show));
});

entry.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = entryFields.name.value.trim();
  const { password, again } = entryFields;
  const ok = await attempt(entry.querySelector("[type=submit]"), entry.querySelector(".error"), () =>
    entryMode === "login" ? account.signIn(name, password.value) : account.register(name, password.value, again.value, entryFields.email.value.trim()));
  if (!ok) return;
  entry.reset();
  showAccount();
  location.hash = "#/cabinet";
});

$("forgot-link").addEventListener("click", () => {
  $("reset-form").hidden = false;
  $("forgot-link").closest("p").hidden = true;
  $("reset-form").elements.email.focus();
});
$("reset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const rf = $("reset-form");
  const ok = await attempt(rf.querySelector("[type=submit]"), rf.querySelector(".error"), () => account.reset(rf.elements.email.value.trim()));
  if (ok) rf.replaceChildren(make("p", { className: "small", textContent: "Если такая почта привязана к аккаунту — письмо с новым паролем отправлено. Проверь входящие и спам." }));
});

// ---------- Кабинет ----------

const EVENTS = { register: "Аккаунт создан", sign_in: "Вход в кабинет", password: "Пароль изменён", beta: "Бета активирована", admin: "Изменения от администратора", hwid: "Аккаунт привязан к компьютеру", hwid_denied: "Попытка входа с другого компьютера", friend: "Выдана роль Friend", no_friend: "Роль Friend снята" };
const ROLES = { admin: "Admin", friend: "Friend" };
const body = $("cabinet-body");

const group = (title, ...children) => make("section", { className: "group" }, make("h2", { textContent: title }), ...children);
const row = (title, about, ...right) => make("div", { className: "row" },
  make("div", {}, make("b", {}, ...[title].flat()), make("small", { textContent: about })), ...right);
const button = (text, className, action) => {
  const el = make("button", { type: "button", className, textContent: text });
  el.addEventListener("click", action);
  return el;
};

const planRow = ({ beta }) => row(
  [beta ? "Beta" : "Free", make("i", { className: beta ? "dot on" : "dot" })],
  beta ? `До ${date(beta, { year: "numeric" })}` : "Бессрочно",
  make("a", { className: beta ? "pill ghost" : "pill", href: "#/cabinet/plan", textContent: beta ? "Продлить" : "Активировать бету" }),
);

const loaderRow = () => row("Hope Loader", "Windows 10 и 11, 38 МБ. Сам поставит игру и мод",
  linkDownload(make("a", { className: "pill" }, icon("down"), " Скачать")));

// Шифрованная загрузка с кнопкой-прогрессом: Friend и владелец устроены одинаково.
function sealedRow(title, about, getInfo) {
  const output = error();
  const label = make("span", { textContent: "Скачать" });
  const get = make("button", { type: "button", className: "pill" }, icon("down"), " ", label);
  get.addEventListener("click", async () => {
    await attempt(get, output, () => downloadSealed(getInfo, (part) => (label.textContent = `${Math.floor(part * 100)}%`)));
    label.textContent = "Скачать";
  });
  return [row(title, about, get), output];
}

const friendRow = () => sealedRow("Hope Loader Friend", "Отдельная сборка для роли Friend. Windows 10 и 11", account.friendFile);
const accessRow = () => sealedRow("HopeLegitLoader", "Личная сборка владельца. Windows 10 и 11", account.accessFile);

const downloads = ({ role, owner }) => group("Загрузки", loaderRow(),
  ...(role === "friend" ? friendRow() : []),
  ...(owner ? accessRow() : []));

const eventList = ({ events }) => make("ul", { className: "events" }, ...events.slice(0, 8).map((e) =>
  make("li", {}, make("span", { textContent: EVENTS[e.kind] ?? e.kind }),
    make("time", { dateTime: e.at, textContent: new Date(e.at).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }))));

const error = () => {
  const p = make("p", { className: "error" });
  p.setAttribute("role", "alert");
  return p;
};
const field = (label, props) => make("label", {}, label, make("input", props));

const tabs = {
  "": (profile) => [
    group("Подписка", planRow(profile)),
    downloads(profile),
    group("Активность", eventList(profile)),
  ],

  plan(profile) {
    const output = error();
    const submit = make("button", { className: "pill big", textContent: "Активировать" });
    const form = make("form", { className: "box line", noValidate: true },
      field("Ключ", { name: "code", placeholder: "HOPE-XXXXX-XXXXX-XXXXX-XXXXX", autocomplete: "off", spellcheck: false, maxLength: 40 }), submit);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (await attempt(submit, output, () => account.redeem(form.elements.code.value))) showCabinet("plan");
    });
    const buy = make("a", { href: "https://t.me/berberbaraha", target: "_blank", rel: "noopener", textContent: "Купить в Telegram" });
    return [
      group("Сейчас", row([profile.beta ? "Beta" : "Free", make("i", { className: profile.beta ? "dot on" : "dot" })],
        profile.beta ? `До ${date(profile.beta, { year: "numeric" })}` : "Бессрочно")),
      group(profile.beta ? "Продлить бету" : "Активировать бету", form, output, make("p", { className: "small" }, "Нет ключа? ", buy, ", 400 ₽ за 90 дней.")),
    ];
  },

  files: (profile) => [downloads(profile)],

  account(profile) {
    const output = error();
    const submit = make("button", { className: "pill big", textContent: "Сменить пароль" });
    const form = make("form", { className: "box", noValidate: true },
      field("Текущий пароль", { name: "old", type: "password", autocomplete: "current-password", maxLength: 72 }),
      field("Новый пароль", { name: "fresh", type: "password", autocomplete: "new-password", maxLength: 72 }),
      field("Повтори новый", { name: "again", type: "password", autocomplete: "new-password", maxLength: 72 }),
      output, submit);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { old, fresh, again } = form.elements;
      if (!await attempt(submit, output, () => account.changePassword(old.value, fresh.value, again.value))) return;
      form.reset();
      output.textContent = "Пароль изменён";
    });
    const mailOut = error();
    const mailSubmit = make("button", { className: "pill big", textContent: profile.email ? "Сменить почту" : "Привязать почту" });
    const mailForm = make("form", { className: "box", noValidate: true },
      field("Почта", { name: "email", type: "email", autocomplete: "email", maxLength: 254, value: profile.email || "", placeholder: "name@mail.ru" }),
      field("Текущий пароль", { name: "pass", type: "password", autocomplete: "current-password", maxLength: 72 }),
      mailOut, mailSubmit);
    mailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { email, pass } = mailForm.elements;
      if (!await attempt(mailSubmit, mailOut, () => account.setEmail(email.value.trim(), pass.value))) return;
      mailOut.textContent = "Почта сохранена";
    });
    return [
      group("Логин", row(profile.name, `${profile.uid ? `UID ${profile.uid}, в` : "В"} HopeClient с ${date(profile.created, { year: "numeric" })}`)),
      group("Почта", make("p", { className: "small" }, profile.email ? `Привязана: ${profile.email}` : "Не привязана. Привяжи, чтобы сбрасывать пароль по почте."), mailForm),
      group("Пароль", form),
    ];
  },
};

async function showCabinet(tab) {
  let profile;
  try {
    profile = await account.load();
  } catch (e) {
    body.replaceChildren(make("p", { className: "small", textContent: e.message }), button("Попробовать ещё раз", "pill", () => showCabinet(tab)));
    return;
  }
  if (!profile.name) {
    showAccount();
    location.hash = "#/login";
    return;
  }
  $("me-face").textContent = profile.name[0].toUpperCase();
  $("me-name").textContent = profile.name;
  $("me-role").textContent = ROLES[profile.role] ?? "";
  $("me-role").hidden = !ROLES[profile.role];
  $("to-admin").hidden = profile.role !== "admin";
  $("me-about").textContent = `${profile.uid ? `UID ${profile.uid} · ` : ""}${profile.beta ? "Beta" : "Free"} · с ${date(profile.created, { year: "numeric" })}`;
  body.replaceChildren(...(tabs[tab] ?? tabs[""])(profile));
}

$("leave").addEventListener("click", async () => {
  await account.signOut();
  showAccount();
  location.hash = "#/";
});

// ---------- Страницы ----------

const PAGES = {
  "": ["home", "HopeClient: клиент для Minecraft 1.21.4"],
  pricing: ["pricing", "HopeClient: тарифы"],
  login: ["entry", "HopeClient: вход"],
  register: ["entry", "HopeClient: регистрация"],
  cabinet: ["cabinet", "HopeClient: кабинет"],
  admin: ["admin", "HopeClient: админка"],
};

function route() {
  let [page, tab = ""] = location.hash.replace(/^#\/?/, "").split("/");
  if (!Object.hasOwn(PAGES, page)) page = "";
  const name = account.name();
  if ((page === "cabinet" || page === "admin") && !name) return location.replace("#/login");
  if ((page === "login" || page === "register") && name) return location.replace("#/cabinet");

  showAccount();
  const [view, title] = PAGES[page];
  document.title = title;
  const changed = document.body.dataset.page !== view;
  document.body.dataset.page = view;
  for (const main of all("[data-view]")) main.hidden = main.dataset.view !== view;
  if (wings) {
    wings.home = view === "home";
    if (still) wings.frame();
  }
  for (const a of all("#nav a, .tabs a")) {
    const [p, t = ""] = a.hash.replace(/^#\/?/, "").split("/");
    const current = a.hash && (a.closest(".tabs") ? p === page && t === tab : p === ({ register: "login", admin: "cabinet" }[page] ?? page));
    if (current) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (changed) scrollTo({ top: 0, behavior: "instant" });
  openMenu(false);

  if (view === "home") lightWords();
  if (view === "entry") showEntry(page);
  if (view === "cabinet") showCabinet(tab);
  if (view === "admin") showAdmin(tab);
}
addEventListener("hashchange", route);
route();

// Заход считается один раз за открытие вкладки. Заходы с диска и с localhost не в счёт.
if (cloud && location.protocol === "https:" && !sessionStorage.getItem("hope.visit")) {
  sessionStorage.setItem("hope.visit", "1");
  account.visit().catch(() => {});
}
