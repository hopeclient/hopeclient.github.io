// Аккаунты. Два режима с одинаковыми действиями:
// с базой (js/cloud.js заполнен) — Supabase, без неё — аккаунт живёт в этом браузере.

const cloud = Boolean(CLOUD_URL && CLOUD_KEY);

const ERRORS = {
  bad_name: "Логин: от 3 до 16 символов, только латиница, цифры и _",
  bad_password: "Пароль: от 8 символов, не длиннее 72",
  mismatch: "Пароли не совпадают",
  taken: "Этот логин уже занят",
  wrong: "Неверный пароль",
  wrong_old: "Текущий пароль неверный",
  wait: "Слишком много попыток. Подожди 15 минут",
  signed_out: "Сессия закончилась, войди ещё раз",
  blocked: "Аккаунт заблокирован. Напиши нам в Telegram",
  not_admin: "Это доступно только админу",
  is_admin: "С аккаунтом админа так нельзя",
  not_owner: "Роль Friend выдаёт и забирает только владелец",
  not_friend: "Эта сборка доступна только с ролью Friend",
  not_access: "Эта загрузка доступна только владельцу",
  no_file: "Сборка ещё не загружена на сайт",
  bad_file: "Файл скачался с ошибкой. Обнови страницу и попробуй ещё раз",
  no_user: "Такого аккаунта нет в базе",
  bad_number: "Проверь числа: ключей от 1 до 100, дней от 1 до 3650",
  bad_key: "Такого ключа нет или он уже использован",
  bad_email: "Проверь почту: формат вида name@mail.ru",
  email_taken: "Эта почта уже привязана к другому аккаунту",
  no_keys: "Ключи пока не принимаются: сайт ещё не подключён к базе",
  no_base: "Админка заработает, когда сайт подключат к базе",
  network: "Нет связи с сервером. Проверь интернет и попробуй ещё раз",
  storage: "Браузер не даёт сохранять данные. Проверь, не приватное ли это окно",
};

class AccountError extends Error {
  constructor(code) {
    super(ERRORS[code] || "Что-то пошло не так. Попробуй ещё раз");
    this.code = code;
  }
}

// ---------- Память браузера ----------

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem("hope." + key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem("hope." + key);
      else localStorage.setItem("hope." + key, JSON.stringify(value));
    } catch { throw new AccountError("storage"); }
  },
};

const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

async function hashPassword(password, salt) {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", text.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: text.encode(salt), iterations: 200_000 }, key, 256));
}

const users = () => store.get("users", {});

// Меняет текущий аккаунт в браузере и сохраняет его.
function editUser(change) {
  const all = users();
  const user = all[store.get("user", "")];
  if (!user) throw new AccountError("signed_out");
  const result = change(user);
  store.set("users", all);
  return result;
}
const note = (user, kind) => { user.events = [{ kind, at: new Date().toISOString() }, ...user.events].slice(0, 20); };

const local = {
  async register(name, password) {
    const all = users();
    const id = name.toLowerCase();
    if (Object.hasOwn(all, id)) throw new AccountError("taken");
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const user = { name, salt, hash: await hashPassword(password, salt), created: new Date().toISOString(), events: [] };
    note(user, "register");
    store.set("users", { ...all, [id]: user });
    store.set("user", id);
  },
  async signIn(name, password) {
    const id = name.toLowerCase();
    const user = Object.hasOwn(users(), id) ? users()[id] : null;
    if (!user || await hashPassword(password, user.salt) !== user.hash) throw new AccountError(user ? "wrong" : "no_user");
    store.set("user", id);
    editUser((u) => note(u, "sign_in"));
  },
  async signOut() { store.set("user", null); },
  async me() {
    return editUser((u) => ({ name: u.name, created: u.created, beta: null, events: u.events }));
  },
  async changePassword(old, password) {
    const user = users()[store.get("user", "")];
    if (!user) throw new AccountError("signed_out");
    if (await hashPassword(old, user.salt) !== user.hash) throw new AccountError("wrong_old");
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await hashPassword(password, salt);
    editUser((u) => {
      Object.assign(u, { salt, hash });
      note(u, "password");
    });
  },
  async redeem() { throw new AccountError("no_keys"); },
  async setEmail() { throw new AccountError("no_base"); },
  async reset() {},
};

// ---------- База ----------

async function call(name, args = {}) {
  let answer;
  try {
    const response = await fetch(`${CLOUD_URL}/rest/v1/rpc/hope_${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CLOUD_KEY },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new Error(String(response.status));
    answer = await response.json();
  } catch {
    throw new AccountError("network");
  }
  if (answer?.error === "signed_out") store.set("session", null);
  if (answer?.error) throw new AccountError(answer.error);
  return answer;
}
const mine = (name, args) => call(name, { p_token: store.get("session", {}).token ?? "", ...args });

const enter = (answer) => store.set("session", { token: answer.token, name: answer.name });

const remote = {
  register: async (name, password, email) => enter(await call("register", { p_name: name, p_password: password, p_email: email || null })),
  signIn: async (name, password) => enter(await call("sign_in", { p_name: name, p_password: password })),
  async signOut() {
    const { token } = store.get("session", {});
    store.set("session", null);
    await call("sign_out", { p_token: token }).catch(() => {});
  },
  me: () => mine("me"),
  changePassword: (old, password) => mine("change_password", { p_old: old, p_new: password })
    .catch((e) => { throw e.code === "wrong" ? new AccountError("wrong_old") : e; }),
  redeem: (code) => mine("redeem", { p_code: code }),
  setEmail: (email, password) => mine("set_email", { p_email: email, p_password: password }),
  reset: (email) => call("reset", { p_email: email }),
  friendFile: () => mine("friend"),
  accessFile: () => mine("access"),
  visit: () => call("visit"),
  stats: () => mine("admin_stats"),
  users: (search, page) => mine("admin_users", { p_search: search, p_page: page }),
  editUser: (uid, action, days = null) => mine("admin_edit", { p_uid: uid, p_action: action, p_days: days }),
  setFriend: (uid, on) => mine("admin_friend", { p_uid: uid, p_on: on }),
  keys: async () => (await mine("admin_keys")).keys,
  newKeys: async (count, days) => (await mine("admin_new_keys", { p_count: count, p_days: days })).keys,
  removeKey: (code) => mine("admin_remove_key", { p_code: code }),
};

// ---------- Для страниц ----------

const server = cloud ? remote : local;

function checkPassword(password, again) {
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) throw new AccountError("bad_password");
  if (password !== again) throw new AccountError("mismatch");
}

const account = {
  ...server,
  // Имя без запроса на сервер, для шапки.
  name: () => (cloud ? store.get("session", {}).name : users()[store.get("user", "")]?.name) ?? "",
  async load() {
    if (!account.name()) throw new AccountError("signed_out");
    return server.me();
  },
  async register(name, password, again, email) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new AccountError("bad_name");
    checkPassword(password, again);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AccountError("bad_email");
    await server.register(name, password, email);
  },
  async changePassword(old, password, again) {
    checkPassword(password, again);
    await server.changePassword(old, password);
  },
};
