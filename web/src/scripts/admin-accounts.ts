import { ApiError, ensureSession, isRole, isStaff, roleLabels, validPassword, validUsername } from './admin-session';
import type { AdminRequest, MessageKind, SessionData, Staff } from './admin-session';

export type AccountSection = 'dashboard' | 'account' | 'users' | 'settings';
type AccountOptions = {
  run(target: HTMLElement, pending: string, action: (request: AdminRequest) => Promise<void>): void;
  announce(target: HTMLElement, message?: string, kind?: MessageKind): void;
  applySession(data: SessionData): void;
};
type Settings = {
  announcementEnabled: boolean;
  announcementRu: string;
};
const dashboardKeys = {
  published: 'Активные туры',
  drafts: 'Черновики туров',
  expired: 'Истёкшие туры',
  hot: 'Активные горящие туры',
  leads: 'Всего заявок',
  newLeads: 'Новые заявки',
  content: 'Материалы',
  media: 'Изображения',
} as const;

const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error('Account interface could not initialize');
  return node as T;
};

function assertUser(data: unknown): Staff {
  if (!isStaff(data)) throw new ApiError(502);
  return data;
}

function showSettingsValue(data: unknown): Settings {
  if (!data || typeof data !== 'object') throw new ApiError(502);
  const v = data as Partial<Settings>;
  if (typeof v.announcementEnabled !== 'boolean' || typeof v.announcementRu !== 'string') throw new ApiError(502);
  return { announcementEnabled: v.announcementEnabled, announcementRu: v.announcementRu };
}

export function mountAccounts({ run, announce, applySession }: AccountOptions) {
  const panels = {
    account: el('admin-account'),
    dashboard: el('admin-dashboard'),
    users: el('admin-users'),
    settings: el('admin-settings'),
  };
  const stats = el('admin-dashboard-counts');
  const stageMessage = el('admin-status');
  const sessionUser = el('admin-session-user');
  const accountIdentity = el('admin-account-identity');
  const pwdForm = el<HTMLFormElement>('admin-password-form');
  const currentPassword = el<HTMLInputElement>('admin-current-password');
  const ownNewPassword = el<HTMLInputElement>('admin-own-new-password');
  const repeatPassword = el<HTMLInputElement>('admin-password-repeat');
  const pwdMessage = el('admin-password-message');
  const createForm = el<HTMLFormElement>('admin-create-user');
  const newUsername = el<HTMLInputElement>('admin-new-username');
  const newPassword = el<HTMLInputElement>('admin-new-password');
  const newRole = el<HTMLSelectElement>('admin-new-role');
  const userList = el('admin-user-list');
  const userMessage = el('admin-users-message');
  const settingsForm = el<HTMLFormElement>('admin-settings-form');
  const settingsMessage = el('admin-settings-message');
  const settingEnabled = el<HTMLInputElement>('admin-announcement-enabled');
  const settingRu = el<HTMLTextAreaElement>('admin-announcement-ru');
  const dashboardRefresh = el<HTMLButtonElement>('admin-refresh-dashboard');
  const usersRefresh = el<HTMLButtonElement>('admin-refresh-users');

  let owner: Staff | null = null;
  let users: Staff[] = [];
  let busy = false;
  let settingsReady = false;

  function setUser(user: Staff): void {
    owner = user;
    stats.dataset.scope = user.role;
    const identity = user.username + ' · ' + roleLabels[user.role];
    sessionUser.textContent = identity;
    accountIdentity.textContent = identity;
  }

  function setBusy(value: boolean): void {
    busy = value;
    dashboardRefresh.disabled = usersRefresh.disabled = value;
    for (const f of [pwdForm, createForm, userList, settingsForm]) {
      for (const control of f.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input, button, select, textarea')) {
        control.disabled = value || (f === settingsForm && !settingsReady);
      }
    }
  }

  function show(section?: AccountSection): void {
    for (const [key, panel] of Object.entries(panels)) panel.hidden = section !== key;
    if (section !== 'users') {
      createForm.reset();
      userList.replaceChildren();
      users = [];
    }
    if (section !== 'account') pwdForm.reset();
    if (section !== 'settings') {
      settingsForm.reset();
      settingsReady = false;
    }
  }

  function renderDashboard(counts: unknown): void {
    if (!counts || typeof counts !== 'object') throw new ApiError(502);
    stats.replaceChildren();
    const valid = counts as Record<string, unknown>;
    for (const [key, label] of Object.entries(dashboardKeys)) {
      const count = valid[key];
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) continue;
      const group = document.createElement('div');
      const term = document.createElement('dt');
      const definition = document.createElement('dd');
      term.textContent = label;
      definition.textContent = new Intl.NumberFormat('ru').format(count);
      group.append(term, definition);
      stats.append(group);
    }
  }

  function loadDashboard(): void {
    if (!owner) return;
    const role = owner.role;
    run(stageMessage, 'Загружаем сводку…', async request => {
      const paths = role === 'admin' ? ['editorial', 'leads'] : role === 'editor' ? ['editorial'] : ['leads'];
      const results = await Promise.all(paths.map(key => request<{ counts: Record<string, unknown> }>('/dashboard/' + key)));
      if (results.some(result => !result.counts || typeof result.counts !== 'object')) throw new ApiError(502);
      renderDashboard(Object.assign({}, ...results.map(result => result.counts)));
      announce(stageMessage, 'Сводка обновлена.');
    });
  }

  function wrapField(label: string, input: HTMLInputElement | HTMLSelectElement): HTMLLabelElement {
    const wrapper = document.createElement('label');
    wrapper.className = 'admin-field';
    const caption = document.createElement('span');
    caption.textContent = label;
    wrapper.append(caption, input);
    return wrapper;
  }

  function userCard(user: Staff): HTMLElement {
    const card = document.createElement('article');
    card.className = 'admin-user';
    card.dataset.userId = String(user.id);
    const title = document.createElement('h3');
    title.textContent = user.username;
    const state = document.createElement('span');
    state.className = 'admin-tag';
    state.textContent = (user.active ? 'Активна' : 'Отключена') + ' · ' + roleLabels[user.role];
    state.dataset.state = user.active ? 'published' : 'draft';
    card.append(title, state);
    if (user.id === owner?.id) {
      const note = document.createElement('p');
      note.className = 'admin-muted';
      note.textContent = 'Это ваша учётная запись. Сменить пароль можно в профиле.';
      card.append(note);
      return card;
    }

    const form = document.createElement('form');
    form.method = 'post';
    form.className = 'admin-user-edit admin-form-grid';
    const role = document.createElement('select');
    role.name = 'role';
    for (const [key, label] of Object.entries(roleLabels)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = label;
      role.append(option);
    }
    role.value = user.role;
    role.disabled = busy;
    const active = document.createElement('select');
    active.name = 'active';
    for (const [key, label] of [['enabled', 'Активна'], ['disabled', 'Отключена']]) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = label;
      active.append(option);
    }
    active.value = user.active ? 'enabled' : 'disabled';
    active.disabled = busy;
    const password = document.createElement('input');
    password.name = 'newPassword';
    password.type = 'password';
    password.autocomplete = 'new-password';
    password.minLength = 12;
    password.maxLength = 72;
    password.disabled = busy;
    const passwordLabel = wrapField('Новый пароль (необязательно)', password);
    passwordLabel.classList.add('admin-wide');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'admin-button admin-button--outline';
    submit.textContent = 'Сохранить доступ';
    submit.disabled = busy;
    form.append(wrapField('Роль сотрудника', role), wrapField('Состояние', active), passwordLabel, submit);
    card.append(form);
    return card;
  }

  function renderUsers(): void {
    userList.replaceChildren(...users.map(userCard));
  }

  function loadUsers(): void {
    if (owner?.role !== 'admin') return;
    run(userMessage, 'Загружаем сотрудников…', async request => {
      const result = await request<{ users: unknown }>('/users');
      if (!Array.isArray(result.users)) throw new ApiError(502);
      users = result.users.map(assertUser);
      renderUsers();
      announce(userMessage, 'Список сотрудников обновлён.');
    });
  }

  function renderSettings(values: Settings): void {
    settingEnabled.checked = values.announcementEnabled;
    settingRu.value = values.announcementRu;
  }

  function loadSettings(): void {
    if (owner?.role !== 'admin') return;
    run(settingsMessage, 'Загружаем настройки…', async request => {
      const result = await request<{ settings: unknown }>('/settings');
      renderSettings(showSettingsValue(result.settings));
      settingsReady = true;
      announce(settingsMessage);
    });
  }

  dashboardRefresh.addEventListener('click', loadDashboard);
  usersRefresh.addEventListener('click', loadUsers);

  pwdForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!owner || busy || !pwdForm.reportValidity()) return;
    if (!validPassword(ownNewPassword.value)) {
      announce(pwdMessage, 'Используйте пароль от 12 символов и не длиннее 72 байт.', 'error');
      ownNewPassword.focus();
      return;
    }
    if (ownNewPassword.value !== repeatPassword.value) {
      announce(pwdMessage, 'Новые пароли не совпадают.', 'error');
      repeatPassword.focus();
      return;
    }
    const payload = { currentPassword: currentPassword.value, newPassword: ownNewPassword.value };
    pwdForm.reset();
    run(pwdMessage, 'Меняем пароль…', async request => {
      const data = ensureSession(await request('/auth/password', 'POST', payload));
      applySession(data);
      announce(pwdMessage, 'Пароль изменён. Другие сеансы закрыты.');
    });
  });

  createForm.addEventListener('submit', event => {
    event.preventDefault();
    if (owner?.role !== 'admin' || busy || !createForm.reportValidity()) return;
    const username = newUsername.value.trim().toLowerCase();
    if (!validUsername(username)) {
      announce(userMessage, 'Укажите логин из 3–40 допустимых символов.', 'error');
      newUsername.focus();
      return;
    }
    if (!validPassword(newPassword.value) || !isRole(newRole.value)) {
      announce(userMessage, 'Пароль должен содержать минимум 12 символов и не превышать 72 байт.', 'error');
      newPassword.focus();
      return;
    }
    const payload = { username, password: newPassword.value, role: newRole.value };
    newPassword.value = '';
    run(userMessage, 'Создаём учётную запись…', async request => {
      const result = await request<{ user: unknown }>('/users', 'POST', payload);
      users = [...users, assertUser(result.user)];
      renderUsers();
      createForm.reset();
      announce(userMessage, 'Сотрудник добавлен.');
    });
  });

  userList.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || owner?.role !== 'admin' || busy || !form.reportValidity()) return;
    const id = Number(form.closest<HTMLElement>('[data-user-id]')?.dataset.userId);
    const user = users.find(row => row.id === id);
    if (!user || user.id === owner.id) return;
    const selectedRole = form.elements.namedItem('role');
    const selectedActive = form.elements.namedItem('active');
    const enteredPassword = form.elements.namedItem('newPassword');
    if (!(selectedRole instanceof HTMLSelectElement) || !isRole(selectedRole.value)
      || !(selectedActive instanceof HTMLSelectElement) || !(enteredPassword instanceof HTMLInputElement)) return;
    const active = selectedActive.value === 'enabled';
    const patch: { role?: Staff['role']; active?: boolean; password?: string } = {};
    if (selectedRole.value !== user.role) patch.role = selectedRole.value;
    if (active !== user.active) patch.active = active;
    if (enteredPassword.value) {
      if (!validPassword(enteredPassword.value)) {
        announce(userMessage, 'Пароль должен содержать минимум 12 символов и не превышать 72 байт.', 'error');
        enteredPassword.focus();
        return;
      }
      patch.password = enteredPassword.value;
      enteredPassword.value = '';
    }
    if (!Object.keys(patch).length) {
      announce(userMessage, 'Настройки доступа не изменились.');
      return;
    }
    if (!window.confirm('Сохранить изменения доступа? Сотруднику понадобится войти заново.')) return;
    run(userMessage, 'Обновляем доступ…', async request => {
      const result = await request<{ user: unknown }>('/users/' + id, 'PATCH', patch);
      const changed = assertUser(result.user);
      users = users.map(row => row.id === id ? changed : row);
      renderUsers();
      announce(userMessage, 'Доступ обновлён. Предыдущие сеансы сотрудника закрыты.');
      requestAnimationFrame(() => userList.querySelector<HTMLSelectElement>('[data-user-id="' + id + '"] select')?.focus());
    });
  });

  settingsForm.addEventListener('submit', event => {
    event.preventDefault();
    if (owner?.role !== 'admin' || busy || !settingsReady || !settingsForm.reportValidity()) return;
    const data: Settings = { announcementEnabled: settingEnabled.checked, announcementRu: settingRu.value.trim() };
    if (data.announcementEnabled && !data.announcementRu) {
      announce(settingsMessage, 'Введите текст объявления.', 'error');
      settingRu.focus();
      return;
    }
    run(settingsMessage, 'Сохраняем настройки…', async request => {
      const result = await request<{ settings: unknown }>('/settings', 'PUT', data);
      renderSettings(showSettingsValue(result.settings));
      announce(settingsMessage, 'Настройки сохранены.');
    });
  });

  function open(section: AccountSection): void {
    el('admin-' + section + '-title').focus();
    if (section === 'dashboard') loadDashboard();
    if (section === 'users') loadUsers();
    if (section === 'settings') loadSettings();
  }

  function clear(): void {
    owner = null;
    sessionUser.textContent = accountIdentity.textContent = '';
    delete stats.dataset.scope;
    stats.replaceChildren();
    pwdForm.reset();
    createForm.reset();
    settingsForm.reset();
    settingsReady = false;
    users = [];
    userList.replaceChildren();
    for (const target of [pwdMessage, userMessage, settingsMessage]) announce(target);
    show();
  }

  return { setUser, setBusy, show, open, clear };
}
