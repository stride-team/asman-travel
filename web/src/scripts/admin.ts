import { mountEditorial } from './admin-editorial';

type TourValues = {
  slug: string;
  title: string;
  region: string;
  destination: string;
  summary: string;
  description: string;
  departureCity: string;
  departureDate: string | null;
  nights: number | null;
  travelersMax: number | null;
  priceAmount: number | null;
  priceCurrency: string;
  priceUnit: string;
  hotelStars: number | null;
  mealPlan: string;
  image: string;
  hot: boolean;
  published: boolean;
  expiresAt: string | null;
  source: string;
};

type Tour = TourValues & { id: number; updatedAt: string };

const statusLabels = {
  new: 'Новая',
  in_progress: 'В работе',
  contacted: 'Связались',
  proposal: 'Предложение отправлено',
  completed: 'Завершена',
  cancelled: 'Отменена',
} as const;

type LeadStatus = keyof typeof statusLabels;
type Lead = {
  id: number;
  name: string;
  phone: string;
  region: string;
  budget: string;
  dates: string;
  travelers: number;
  consent: boolean;
  comment: string;
  tourSlug: string;
  status: LeadStatus;
  createdAt: string;
  updatedAt: string;
};

type Session = { token: string; controller: AbortController };
type Section = 'tours' | 'leads' | 'editorial' | 'media';
type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type MessageKind = 'success' | 'error' | 'pending';

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly fields: string[] = [],
    readonly code = "",
  ) {
    super('Admin API error');
  }
}

const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error('Admin interface could not initialize');
  return node as T;
};

const boot = el('admin-boot');
const loginPanel = el('admin-login');
const auth = el<HTMLFormElement>('admin-auth');
const tokenInput = el<HTMLInputElement>('admin-token');
const loginButton = auth.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const loginMessage = el('admin-login-message');
const cabinet = el('admin-cabinet');
const cabinetMessage = el('admin-status');
const toursPanel = el('admin-tours');
const list = el('admin-tour-list');
const tourEmpty = el('admin-tour-empty');
const search = el<HTMLInputElement>('admin-search');
const editor = el<HTMLFormElement>('admin-tour-form');
const editorFields = Array.from(editor.querySelectorAll('fieldset'));
const editorTitle = el('admin-editor-title');
const editorState = el('admin-editor-state');
const editorMessage = el('admin-editor-message');
const save = el<HTMLButtonElement>('admin-save');
const publish = el<HTMLButtonElement>('admin-publish');
const unpublish = el<HTMLButtonElement>('admin-unpublish');
const remove = el<HTMLButtonElement>('admin-delete');
const add = el<HTMLButtonElement>('admin-new-tour');
const refreshTours = el<HTMLButtonElement>('admin-refresh-tours');
const leadsPanel = el('admin-leads');
const leadList = el('admin-lead-list');
const leadEmpty = el('admin-lead-empty');
const refreshLeads = el<HTMLButtonElement>('admin-refresh-leads');
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]'));
const confirmDelete = el<HTMLDialogElement>('admin-confirm');

const editableKeys = [
  'slug', 'title', 'region', 'destination', 'summary', 'description', 'departureCity',
  'departureDate', 'nights', 'travelersMax', 'priceAmount', 'priceCurrency', 'priceUnit',
  'hotelStars', 'mealPlan', 'image', 'expiresAt', 'source',
] as const;

const regions: Readonly<Record<string, string>> = {
  turkey: 'Турция', egypt: 'Египет', asia: 'Азия', europe: 'Европа',
};

let session: Session | null = null;
let busy = false;
let section: Section = 'tours';
let tours: Tour[] = [];
let activeTour: Tour | null = null;
let dirty = false;
let pendingDelete: string | null = null;

function field(name: string): FormField {
  return editor.elements.namedItem(name) as FormField;
}

function announce(target: HTMLElement, message = '', kind: MessageKind = 'success'): void {
  target.dataset.kind = kind;
  target.textContent = message;
}

function clearErrors(): void {
  for (const key of editableKeys) field(key).removeAttribute('aria-invalid');
}

function setBusy(next: boolean): void {
  busy = next;
  auth.setAttribute('aria-busy', String(next && !loginPanel.hidden));
  tokenInput.disabled = loginButton.disabled = next;
  search.disabled = add.disabled = refreshTours.disabled = refreshLeads.disabled = next;
  for (const f of editorFields) f.disabled = next;
  save.disabled = publish.disabled = unpublish.disabled = remove.disabled = next;
  for (const button of tabs) button.disabled = next;
  for (const button of list.querySelectorAll('button')) button.disabled = next;
  for (const control of leadList.querySelectorAll('select, button')) {
    if (control instanceof HTMLSelectElement || control instanceof HTMLButtonElement) control.disabled = next;
  }
  editorial.setBusy(next);
}

function setSection(next: Section): void {
  section = next;
  toursPanel.hidden = next !== 'tours';
  leadsPanel.hidden = next !== 'leads';
  editorial.show(next === 'editorial' || next === 'media' ? next : undefined);
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.adminTab === next));
  if (next !== 'leads') {
    leadList.replaceChildren();
    leadEmpty.textContent = '';
  }
}

function lock(message = '', focus = true): void {
  session?.controller.abort();
  session = null;
  tours = [];
  pendingDelete = null;
  if (confirmDelete.open) confirmDelete.close();
  search.value = '';
  list.replaceChildren();
  tourEmpty.textContent = '';
  setSection('tours');
  editorial.clear();
  setEditor(null);
  cabinet.hidden = true;
  loginPanel.hidden = false;
  tokenInput.value = '';
  setBusy(false);
  announce(cabinetMessage);
  announce(loginMessage, message, message ? 'error' : 'success');
  if (focus) tokenInput.focus();
}

async function request<T>(s: Session, path: string, method = 'GET', payload?: unknown): Promise<T> {
  const headers = new Headers({ Accept: 'application/json', Authorization: 'Bearer ' + s.token });
  const raw = payload instanceof Blob ? payload : null;
  if (payload !== undefined) headers.set('Content-Type', raw?.type ?? 'application/json');
  const response = await fetch('/api/admin' + path, {
    method, headers, body: raw ?? (payload === undefined ? undefined : JSON.stringify(payload)),
    mode: 'same-origin', cache: 'no-store', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([s.controller.signal, AbortSignal.timeout(raw ? 30000 : 14000)]),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (session !== s || s.controller.signal.aborted) throw new DOMException('Session ended', 'AbortError');
  if (!response.ok) {
    const fields = data?.error?.fields;
    throw new ApiError(response.status, fields && typeof fields === 'object' ? Object.keys(fields) : [],
      typeof data?.error?.code === 'string' ? data.error.code : '');
  }
  if (response.status !== 204 && (!data || typeof data !== 'object')) throw new ApiError(502);
  return data as T;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return 'Токен не принят. Проверьте его у администратора.';
    if (error.status === 404) return 'Запись не найдена. Обновите список и проверьте её состояние.';
    if (error.code === 'invalid_image') return 'Изображение не принято. Проверьте формат и размер: до 4096 px по стороне и до 12 Мп.';
    if (error.code === 'invalid_filename') return 'Переименуйте файл и попробуйте снова.';
    if (error.status === 413 || error.status === 415) return 'Загрузите JPEG или PNG размером до 4 МБ.';
    if (error.status === 409) return 'Конфликт данных. Проверьте, не занят ли код тура, и обновите список.';
    if (error.status === 422 || error.status === 400) return 'Не удалось сохранить запись. Проверьте отмеченные поля и условия публикации.';
    if (error.status === 429) return 'Слишком много запросов. Подождите немного и повторите.';
    if (error.status === 503) return 'Кабинет пока недоступен. Проверьте настройку базы данных и доступа на сервере.';
    return 'Сервер не подтвердил операцию. Обновите список перед повтором.';
  }
  return 'Ответ не получен. Проверьте подключение и обновите список перед повтором.';
}

async function run(
  s: Session, target: HTMLElement, pending: string, action: () => Promise<void>,
): Promise<void> {
  if (busy || session !== s) return;
  setBusy(true);
  announce(target, pending, 'pending');
  // Login is the only action that can start with the cabinet hidden.
  const loggingIn = cabinet.hidden;
  let firstInvalid: FormField | null = null;
  try {
    await action();
  } catch (error) {
    if (session !== s) return;
    if (loggingIn || (error instanceof ApiError && (error.status === 401 || error.status === 403))) {
      lock(errorMessage(error));
      return;
    }
    announce(target, errorMessage(error), 'error');
    if (target === editorMessage && error instanceof ApiError) {
      for (const key of editableKeys) {
        if (error.fields.includes(key)) {
          const invalid = field(key);
          invalid.setAttribute('aria-invalid', 'true');
          firstInvalid ??= invalid;
        }
      }
    }
  } finally {
    if (session === s) setBusy(false);
  }
  if (firstInvalid) firstInvalid.focus();
}

function inputDate(t: string | null): string {
  if (!t) return '';
  const d = new Date(t);
  if (!Number.isFinite(d.valueOf())) return '';
  const local = new Date(d.valueOf() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 19);
}

function displayTimestamp(t: string): string {
  const d = new Date(t);
  return Number.isFinite(d.valueOf())
    ? new Intl.DateTimeFormat('ru-KG', { dateStyle: 'medium', timeStyle: 'short' }).format(d)
    : '—';
}

function bishkekDate(now = new Date()): string {
  return new Date(now.valueOf() + 6 * 3600000).toISOString().slice(0, 10);
}

function tourState(tour: Tour | null): { label: string; key: string } {
  if (!tour) return { label: 'Не сохранён', key: 'new' };
  if (!tour.published) return { label: 'Черновик', key: 'draft' };
  const now = new Date();
  if ((tour.expiresAt && Date.parse(tour.expiresAt) <= now.valueOf())
    || (tour.departureDate && tour.departureDate < bishkekDate(now))) {
    return { label: 'Срок истёк', key: 'expired' };
  }
  return { label: 'Опубликован', key: 'published' };
}

function refreshSelection(): void {
  for (const row of list.querySelectorAll('button')) {
    row.setAttribute('aria-pressed', String(row.dataset.slug === activeTour?.slug));
  }
}

function setEditor(tour: Tour | null, focus = false): void {
  activeTour = tour;
  editor.reset();
  clearErrors();
  if (tour) {
    for (const key of editableKeys) {
      const current = tour[key];
      if (key === 'expiresAt') {
        field(key).value = inputDate(tour.expiresAt);
      } else if (current !== null && current !== undefined && current !== '') {
        field(key).value = String(current);
      }
    }
    (field('hot') as HTMLInputElement).checked = tour.hot;
  }
  (field('slug') as HTMLInputElement).readOnly = !!tour;
  editorTitle.textContent = tour?.title ?? 'Новый тур';
  const state = tourState(tour);
  editorState.dataset.state = state.key;
  editorState.textContent = state.label;
  save.textContent = tour?.published ? 'Сохранить изменения' : 'Сохранить черновик';
  publish.hidden = !!tour?.published;
  unpublish.hidden = !tour?.published;
  remove.hidden = !tour;
  refreshSelection();
  announce(editorMessage);
  dirty = false;
  if (focus) editorTitle.focus();
}

function canChangeEditor(): boolean {
  return !dirty || window.confirm('Не сохранять изменения в этой карточке?');
}

function renderTours(): void {
  const query = search.value.trim().toLocaleLowerCase('ru');
  const visible = tours.filter(t =>
    !query || [t.title, t.slug, t.destination].join(' ').toLocaleLowerCase('ru').includes(query),
  );
  list.replaceChildren();
  for (const tour of visible) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'admin-record';
    row.dataset.slug = tour.slug;
    row.disabled = busy;
    row.setAttribute('aria-pressed', String(tour.slug === activeTour?.slug));
    const name = document.createElement('strong');
    name.textContent = tour.title;
    const state = document.createElement('span');
    state.className = 'admin-tag';
    const badge = tourState(tour);
    state.dataset.state = badge.key;
    state.textContent = badge.label;
    row.append(name, state);
    list.append(row);
  }
  tourEmpty.textContent = visible.length ? ''
    : query && tours.length ? 'По этому запросу ничего не найдено.'
      : 'Пока нет предложений. Добавьте первый тур или черновик.';
}

function ensureTour(tour: Tour | undefined): Tour {
  if (!tour || typeof tour.slug !== 'string' || typeof tour.title !== 'string') throw new ApiError(502);
  return tour;
}

function replaceTour(tour: Tour): void {
  const index = tours.findIndex(t => t.slug === tour.slug);
  if (index < 0) tours.unshift(tour);
  else tours.splice(index, 1, tour);
  renderTours();
}

function readEditor(desiredPublication: boolean): TourValues | null {
  if (!editor.reportValidity()) return null;
  const value = (name: string) => field(name).value.trim();
  const number = (name: string) => value(name) ? Number(value(name)) : null;
  const date = value('expiresAt') ? new Date(value('expiresAt')) : null;
  if (date && !Number.isFinite(date.valueOf())) {
    field('expiresAt').setAttribute('aria-invalid', 'true');
    announce(editorMessage, 'Укажите корректный срок действия.', 'error');
    field('expiresAt').focus();
    return null;
  }
  const payload: TourValues = {
    slug: value('slug'), title: value('title'), region: value('region'), destination: value('destination'),
    summary: value('summary'), description: value('description'), departureCity: value('departureCity'),
    departureDate: value('departureDate') || null, nights: number('nights'), travelersMax: number('travelersMax'),
    priceAmount: number('priceAmount'), priceCurrency: value('priceCurrency'), priceUnit: value('priceUnit'),
    hotelStars: number('hotelStars'), mealPlan: value('mealPlan'), image: value('image'), source: value('source'),
    hot: (field('hot') as HTMLInputElement).checked, published: desiredPublication, expiresAt: date?.toISOString() ?? null,
  };
  if (desiredPublication) {
    let problem: [name: string, reason: string] | null = null;
    if (!payload.source) problem = ['source', 'Укажите подтверждённый источник условий тура.'];
    else if (!payload.departureDate && !payload.expiresAt) problem = ['departureDate', 'Укажите дату вылета или срок действия тура.'];
    else if (date && date.valueOf() <= Date.now()) problem = ['expiresAt', 'Срок действия должен быть в будущем.'];
    else if (payload.departureDate && payload.departureDate < bishkekDate()) {
      problem = ['departureDate', 'Дата вылета уже прошла.'];
    }
    if (problem) {
      const [name, reason] = problem;
      announce(editorMessage, reason, 'error');
      field(name).setAttribute('aria-invalid', 'true');
      field(name).focus();
      return null;
    }
  }
  return payload;
}

function persistedValues(tour: Tour): TourValues {
  const { id: _id, updatedAt: _updatedAt, ...payload } = tour;
  return payload;
}

function leadCard(lead: Lead): HTMLElement {
  const card = document.createElement('article');
  card.className = 'admin-lead';
  card.dataset.leadId = String(lead.id);
  const title = document.createElement('h3');
  title.textContent = lead.name || 'Заявка';
  const note = document.createElement('p');
  note.className = 'admin-muted';
  note.textContent = '№ ' + lead.id + ' · ' + displayTimestamp(lead.createdAt);
  const details = document.createElement('dl');
  const items: Array<[string, string]> = [
    ['Телефон', lead.phone],
    ['Направление', regions[lead.region] ?? lead.region ?? ''],
    ['Даты', lead.dates],
    ['Туристов', lead.travelers ? String(lead.travelers) : ''],
    ['Бюджет', lead.budget],
    ['Код тура', lead.tourSlug],
    ['Комментарий', lead.comment],
  ];
  for (const [label, value] of items) {
    if (!value) continue;
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    details.append(dt, dd);
  }

  const form = document.createElement('form');
  form.method = 'post';
  const label = document.createElement('label');
  label.className = 'admin-field';
  const select = document.createElement('select');
  select.name = 'status';
  select.id = 'lead-status-' + lead.id;
  select.dataset.savedStatus = lead.status;
  select.disabled = busy;
  label.htmlFor = select.id;
  const labelText = document.createElement('span');
  labelText.textContent = 'Статус';
  const button = document.createElement('button');
  button.type = 'submit';
  button.className = 'admin-button admin-button--outline';
  button.textContent = 'Сохранить статус';
  button.disabled = busy;
  for (const [value, name] of Object.entries(statusLabels)) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = name;
    select.append(option);
  }
  select.value = Object.hasOwn(statusLabels, lead.status) ? lead.status : 'new';
  label.append(labelText, select);
  form.append(label, button);
  card.append(title, note, details, form);
  return card;
}

async function loadLeads(s: Session): Promise<void> {
  announce(cabinetMessage, 'Загружаем заявки…', 'pending');
  const result = await request<{ leads: Lead[] }>(s, '/leads');
  if (!Array.isArray(result.leads)) throw new ApiError(502);
  leadList.replaceChildren(...result.leads.map(leadCard));
  leadEmpty.textContent = result.leads.length ? '' : 'Заявок пока нет.';
  announce(cabinetMessage, result.leads.length ? 'Заявки загружены.' : '');
}

const editorial = mountEditorial({
  announce,
  run(target, pending, action) {
    if (!session) return;
    const s = session;
    void run(s, target, pending, () =>
      action(<T>(path: string, method?: string, payload?: unknown) => request<T>(s, path, method, payload)));
  },
});

auth.addEventListener('submit', event => {
  event.preventDefault();
  if (busy || session) return;
  const token = tokenInput.value.trim();
  tokenInput.value = '';
  if (!token) {
    announce(loginMessage, 'Введите токен доступа.', 'error');
    tokenInput.focus();
    return;
  }
  const s = { token, controller: new AbortController() };
  session = s;
  void run(s, loginMessage, 'Проверяем доступ…', async () => {
    const result = await request<{ tours: Tour[] }>(s, '/tours');
    if (!Array.isArray(result.tours)) throw new ApiError(502);
    tours = result.tours.map(ensureTour);
    loginPanel.hidden = true;
    cabinet.hidden = false;
    setSection('tours');
    setEditor(null);
    renderTours();
    announce(cabinetMessage, 'Кабинет открыт.');
    el('admin-catalog-title').focus();
  });
});

el('admin-logout').addEventListener('click', () => lock());
window.addEventListener('pagehide', () => lock('', false));

for (const button of tabs) {
  button.addEventListener('click', () => {
    if (!session || busy) return;
    const next = button.dataset.adminTab;
    if (!next || next === section || !['tours', 'leads', 'editorial', 'media'].includes(next)) return;
    setSection(next as Section);
    announce(cabinetMessage);
    if (next === 'editorial' || next === 'media') editorial.open(next);
    else if (next === 'leads') {
      el('admin-leads-title').focus();
      const s = session;
      void run(s, cabinetMessage, 'Загружаем заявки…', () => loadLeads(s));
    } else el('admin-catalog-title').focus();
  });
}

refreshTours.addEventListener('click', () => {
  if (!session) return;
  const s = session;
  void run(s, cabinetMessage, 'Обновляем предложения…', async () => {
    const result = await request<{ tours: Tour[] }>(s, '/tours');
    if (!Array.isArray(result.tours)) throw new ApiError(502);
    tours = result.tours.map(ensureTour);
    const current = activeTour && tours.find(t => t.slug === activeTour?.slug);
    if (!dirty && activeTour) setEditor(current || null);
    renderTours();
    announce(cabinetMessage, 'Список обновлён.');
  });
});

refreshLeads.addEventListener('click', () => {
  if (!session) return;
  const s = session;
  void run(s, cabinetMessage, 'Загружаем заявки…', () => loadLeads(s));
});

leadList.addEventListener('submit', event => {
  event.preventDefault();
  if (!session || !(event.target instanceof HTMLFormElement)) return;
  const form = event.target;
  const card = form.closest<HTMLElement>('[data-lead-id]');
  const id = card?.dataset.leadId;
  const select = form.elements.namedItem('status');
  if (!card || !id || !/^\d+$/.test(id) || !(select instanceof HTMLSelectElement)) return;
  if (!Object.hasOwn(statusLabels, select.value)) return;
  if (select.value === select.dataset.savedStatus) {
    announce(cabinetMessage, 'Статус не изменился.');
    return;
  }
  const s = session;
  const next = select.value;
  void run(s, cabinetMessage, 'Сохраняем статус заявки…', async () => {
    const result = await request<{ lead: Lead }>(s, '/leads/' + id, 'PATCH', { status: next });
    if (!result.lead || String(result.lead.id) !== id) throw new ApiError(502);
    const replacement = leadCard(result.lead);
    card.replaceWith(replacement);
    announce(cabinetMessage, 'Статус сохранён.');
    // The triggering element was removed; restore focus after the busy state ends.
    requestAnimationFrame(() => {
      if (session === s && !leadsPanel.hidden) replacement.querySelector('select')?.focus();
    });
  });
});

search.addEventListener('input', renderTours);
add.addEventListener('click', () => {
  if (!busy && canChangeEditor()) setEditor(null, true);
});
list.addEventListener('click', event => {
  if (busy || !(event.target instanceof Element)) return;
  const row = event.target.closest<HTMLButtonElement>('button[data-slug]');
  const tour = tours.find(t => t.slug === row?.dataset.slug);
  if (!tour) return;
  if (tour.slug === activeTour?.slug && tour.updatedAt === activeTour.updatedAt) editorTitle.focus();
  else if (canChangeEditor()) setEditor(tour, true);
});

editor.addEventListener('input', event => {
  dirty = true;
  if (event.target instanceof HTMLElement) event.target.removeAttribute('aria-invalid');
});

editor.addEventListener('submit', event => {
  event.preventDefault();
  if (!session || busy) return;
  clearErrors();
  const s = session;
  const editing = activeTour;
  const publishing = !!editing?.published || event.submitter === publish;
  const data = readEditor(publishing);
  if (!data) return;
  if (editing) {
    const latest = tours.find(t => t.slug === editing.slug);
    if (!latest || latest.updatedAt !== editing.updatedAt) {
      announce(editorMessage, 'Карточка изменилась. Выберите её заново из списка перед сохранением.', 'error');
      return;
    }
  }
  void run(s, editorMessage, 'Сохраняем предложение…', async () => {
    const path = editing ? '/tours/' + encodeURIComponent(editing.slug) : '/tours';
    const result = await request<{ tour: Tour }>(s, path, editing ? 'PUT' : 'POST', data);
    const tour = ensureTour(result.tour);
    replaceTour(tour);
    setEditor(tour);
    announce(editorMessage, tour.published ? 'Предложение опубликовано.' : 'Черновик сохранён.');
    editorTitle.focus();
  });
});

unpublish.addEventListener('click', () => {
  if (!session || !activeTour?.published || busy || !canChangeEditor()) return;
  const s = session;
  const path = '/tours/' + encodeURIComponent(activeTour.slug);
  void run(s, editorMessage, 'Снимаем предложение с публикации…', async () => {
    const current = ensureTour((await request<{ tour: Tour }>(s, path)).tour);
    const updated = ensureTour((await request<{ tour: Tour }>(s, path, 'PUT',
      { ...persistedValues(current), published: false })).tour);
    if (updated.published) throw new ApiError(502);
    replaceTour(updated);
    setEditor(updated);
    announce(editorMessage, 'Тур снят с публикации.');
    editorTitle.focus();
  });
});

remove.addEventListener('click', () => {
  if (!session || !activeTour || busy) return;
  pendingDelete = activeTour.slug;
  confirmDelete.returnValue = 'cancel';
  confirmDelete.showModal();
});

confirmDelete.addEventListener('close', () => {
  const slug = pendingDelete;
  pendingDelete = null;
  if (confirmDelete.returnValue !== 'delete' || !slug || !session || busy) return;
  const s = session;
  void run(s, editorMessage, 'Удаляем предложение…', async () => {
    await request<null>(s, '/tours/' + encodeURIComponent(slug), 'DELETE');
    tours = tours.filter(t => t.slug !== slug);
    setEditor(null);
    renderTours();
    announce(editorMessage, 'Предложение удалено.');
    editorTitle.focus();
  });
});

boot.hidden = true;
loginPanel.hidden = false;
