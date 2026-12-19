import { mountEditorial } from './admin-editorial';
import { mountAccounts } from './admin-accounts';
import type { AccountSection } from './admin-accounts';
import { adminFetch, ApiError, ensureSession } from './admin-session';
import type { MessageKind, Session, SessionData } from './admin-session';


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
  details?: TourDetails;
};

type TourDetails = {
  resort?: string;
  travelStyle?: string;
  hotelName?: string;
  roomCategory?: string;
  flightInfo?: string;
  includes?: string[];
  extras?: string[];
  bookingTerms?: string;
  images?: string[];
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
  departureCity?: string;
  nights?: number;
  adults?: number;
  children?: number;
  travelStyle?: string;
  currency?: string;
};

type Section = 'tours' | 'leads' | 'editorial' | 'media' | AccountSection;
type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const allSections: readonly Section[] = ['dashboard', 'tours', 'leads', 'editorial', 'media', 'users', 'settings', 'account'];

const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error('Admin interface could not initialize');
  return node as T;
};

const boot = el('admin-boot');
const loginPanel = el('admin-login');
const auth = el<HTMLFormElement>('admin-auth');
const loginUsername = el<HTMLInputElement>('admin-username');
const loginPassword = el<HTMLInputElement>('admin-password');
const loginButton = auth.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const loginMessage = el('admin-login-message');
const cabinet = el('admin-cabinet');
const cabinetMessage = el('admin-status');
const toursPanel = el('admin-tours');
const list = el('admin-tour-list');
const tourEmpty = el('admin-tour-empty');
const search = el<HTMLInputElement>('admin-search');
const tourFilter = el<HTMLSelectElement>('admin-tour-filter');
const moreTours = el<HTMLButtonElement>('admin-more-tours');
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
const previousLeads = el<HTMLButtonElement>('admin-prev-leads');
const nextLeads = el<HTMLButtonElement>('admin-next-leads');
const leadFilter = el<HTMLSelectElement>('admin-lead-filter');
const leadPageIndicator = el('admin-lead-page');
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]'));
const confirmDelete = el<HTMLDialogElement>('admin-confirm');
const logout = el<HTMLButtonElement>('admin-logout');
const previewTour = el<HTMLButtonElement>('admin-preview-tour');
const previewDialog = el<HTMLDialogElement>('admin-tour-preview');

const editableKeys = [
  'slug', 'title', 'region', 'destination', 'summary', 'description', 'departureCity',
  'departureDate', 'nights', 'travelersMax', 'priceAmount', 'priceCurrency', 'priceUnit',
  'hotelStars', 'mealPlan', 'image', 'expiresAt', 'source',
] as const;

const detailKeys = ['resort','travelStyle','hotelName','roomCategory','flightInfo','includes','extras','bookingTerms','images'] as const;
const formKeys = [...editableKeys, ...detailKeys];
const styles: Readonly<Record<string, string>> = {
  beach: 'Пляжный', city: 'Городской', family: 'Семейный', adventure: 'Активный', wellness: 'Оздоровительный',
};
const tourPageSize = 20;
const leadPageSize = 15;

const regions: Readonly<Record<string, string>> = {
  turkey: 'Турция', egypt: 'Египет', asia: 'Азия', europe: 'Европа',
};

let session: Session | null = null;
let busy = false;
let section: Section = 'dashboard';
let authentication: AbortController | null = null;
let tours: Tour[] = [];
let tourLimit = tourPageSize;
let leadPage = 1;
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
  for (const key of formKeys) field(key).removeAttribute('aria-invalid');
}

function setBusy(next: boolean): void {
  busy = next;
  auth.setAttribute('aria-busy', String(next && !loginPanel.hidden));
  loginUsername.disabled = loginPassword.disabled = loginButton.disabled = next;
  search.disabled = add.disabled = refreshTours.disabled = refreshLeads.disabled = next;
  tourFilter.disabled = moreTours.disabled = leadFilter.disabled = previousLeads.disabled = nextLeads.disabled = next;
  for (const f of editorFields) f.disabled = next;
  save.disabled = publish.disabled = unpublish.disabled = remove.disabled = logout.disabled = previewTour.disabled = next;
  for (const button of tabs) button.disabled = next;
  for (const button of list.querySelectorAll('button')) button.disabled = next;
  for (const control of leadList.querySelectorAll('select, button')) {
    if (control instanceof HTMLSelectElement || control instanceof HTMLButtonElement) control.disabled = next;
  }
  editorial.setBusy(next);
  accounts.setBusy(next);
}

function setSection(next: Section): void {
  section = next;
  toursPanel.hidden = next !== 'tours';
  leadsPanel.hidden = next !== 'leads';
  editorial.show(next === 'editorial' || next === 'media' ? next : undefined);
  accounts.show(next === 'dashboard' || next === 'account' || next === 'users' || next === 'settings' ? next : undefined);
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.adminTab === next));
  if (next !== 'leads') {
    leadList.replaceChildren();
    leadEmpty.textContent = '';
    previousLeads.hidden = nextLeads.hidden = true;
    leadPageIndicator.textContent = '';
  }
}

function lock(message = '', focus = true): void {
  authentication?.abort();
  authentication = null;
  session?.controller.abort();
  session = null;
  tours = [];
  pendingDelete = null;
  if (confirmDelete.open) confirmDelete.close();
  search.value = tourFilter.value = leadFilter.value = '';
  tourLimit = tourPageSize;
  leadPage = 1;
  list.replaceChildren();
  tourEmpty.textContent = '';
  if (previewDialog.open) previewDialog.close();
  clearTourPreview();
  setSection('dashboard');
  accounts.clear();
  editorial.clear();
  setEditor(null);
  cabinet.hidden = true;
  loginPanel.hidden = false;
  loginPassword.value = '';
  setBusy(false);
  announce(cabinetMessage);
  announce(loginMessage, message, message ? 'error' : 'success');
  if (focus) loginUsername.focus();
}

async function request<T>(s: Session, path: string, method = 'GET', payload?: unknown): Promise<T> {
  const data = await adminFetch<T>(path, method, payload, s.controller.signal, s.csrfToken);
  if (session !== s || s.controller.signal.aborted) throw new DOMException('Session ended', 'AbortError');
  return data;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Сеанс закончился или данные не приняты. Войдите заново.';
    if (error.status === 403) return 'Недостаточно прав или запрос не прошёл проверку. Если операция доступна вашей роли, обновите страницу.';
    if (error.code === 'staff_conflict') return 'Этот логин уже используется или действие оставит сайт без администратора.';
    if (error.code === 'invalid_current_password') return 'Текущий пароль не принят.';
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
  let firstInvalid: FormField | null = null;
  try {
    await action();
  } catch (error) {
    if (session !== s) return;
    if (error instanceof ApiError && error.status === 401) {
      lock(errorMessage(error));
      return;
    }
    announce(target, errorMessage(error), 'error');
    if (target === editorMessage && error instanceof ApiError) {
      for (const key of formKeys) {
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
    for (const key of detailKeys) {
      const value = tour.details?.[key];
      field(key).value = Array.isArray(value) ? value.join('\n') : value ?? '';
    }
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
  const filter = tourFilter.value;
  const visible = tours.filter(t => {
    const key = tourState(t).key;
    return (!query || [t.title, t.slug, t.destination, t.details?.hotelName, t.details?.resort].join(' ').toLocaleLowerCase('ru').includes(query))
      && (!filter || (filter === 'hot' ? (t.hot && key === 'published') : key === filter));
  });
  list.replaceChildren();
  moreTours.hidden = visible.length <= tourLimit;
  for (const tour of visible.slice(0, tourLimit)) {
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
    : (query || filter) && tours.length ? 'По этому запросу ничего не найдено.'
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
  const lineList = (name: string) => value(name).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const details: TourDetails = {
    resort: value('resort'), travelStyle: value('travelStyle'),
    hotelName: value('hotelName'), roomCategory: value('roomCategory'), flightInfo: value('flightInfo'),
    bookingTerms: value('bookingTerms'), includes: lineList('includes'), extras: lineList('extras'), images: lineList('images'),
  };
  for (const [key, lines, limit] of [['includes', details.includes, 12], ['extras', details.extras, 12], ['images', details.images, 8]] as const) {
    if ((lines?.length ?? 0) > limit || lines?.some(line => Array.from(line).length > 250)) {
      field(key).setAttribute('aria-invalid', 'true');
      announce(editorMessage, 'Проверьте число и длину строк в списке.', 'error');
      field(key).focus();
      return null;
    }
  }
  if (activeTour?.details || Object.values(details).some(v => v.length > 0)) payload.details = details;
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
    ['Город вылета', lead.departureCity ?? ''],
    ['Ночей', lead.nights ? String(lead.nights) : ''],
    ['Туристов', lead.travelers ? String(lead.travelers) : ''],
    ['Взрослых', lead.adults ? String(lead.adults) : ''],
    ['Детей', lead.children ? String(lead.children) : ''],
    ['Вид отдыха', styles[lead.travelStyle ?? ''] ?? lead.travelStyle ?? ''],
    ['Валюта', lead.currency ?? ''],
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

async function loadLeads(s: Session, page = leadPage): Promise<void> {
  const filter = leadFilter.value;
  const query = new URLSearchParams({ page: String(page), limit: String(leadPageSize) });
  if (Object.hasOwn(statusLabels, filter)) query.set('status', filter);
  const result = await request<{ leads: Lead[] }>(s, '/leads?' + query);
  if (!Array.isArray(result.leads)) throw new ApiError(502);
  if (!result.leads.length && page > 1 && page > leadPage) {
    nextLeads.hidden = true;
    announce(cabinetMessage, 'Больше заявок нет.');
    return;
  }
  leadPage = page;
  previousLeads.hidden = page <= 1;
  nextLeads.hidden = result.leads.length < leadPageSize;
  leadPageIndicator.textContent = (previousLeads.hidden && nextLeads.hidden) ? '' : 'Страница ' + page;
  leadList.replaceChildren(...result.leads.map(leadCard));
  leadEmpty.textContent = result.leads.length ? '' : 'Заявок не найдено.';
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

const accounts = mountAccounts({
  announce,
  run(target, pending, action) {
    if (!session) return;
    const s = session;
    void run(s, target, pending, () =>
      action(<T>(path: string, method?: string, payload?: unknown) => request<T>(s, path, method, payload)));
  },
  applySession(data) {
    if (!session || session.user.id !== data.user.id) return;
    session.user = data.user;
    session.csrfToken = data.csrfToken;
    accounts.setUser(data.user);
  },
});

function permits(next: Section, data: SessionData): boolean {
  if (next === 'dashboard' || next === 'account') return true;
  if (data.user.role === 'admin') return true;
  return data.user.role === 'editor' ? ['tours', 'editorial', 'media'].includes(next) : next === 'leads';
}

function openCabinet(data: SessionData): void {
  session = { ...data, controller: new AbortController() };
  loginPanel.hidden = true;
  cabinet.hidden = false;
  setEditor(null);
  accounts.setUser(data.user);
  for (const tab of tabs) {
    tab.hidden = !permits(tab.dataset.adminTab as Section, data);
  }
  setSection('dashboard');
  setBusy(false);
  accounts.open('dashboard');
}

async function authenticate(restore: boolean): Promise<void> {
  if (busy || authentication || session) return;
  const controller = new AbortController();
  authentication = controller;
  let payload: { username: string; password: string } | undefined;
  if (!restore) {
    payload = { username: loginUsername.value.trim().toLowerCase(), password: loginPassword.value };
    loginPassword.value = '';
  }
  setBusy(true);
  if (!restore) announce(loginMessage, 'Проверяем данные…', 'pending');
  try {
    const response = await adminFetch(restore ? '/auth/session' : '/auth/login', restore ? 'GET' : 'POST', payload, controller.signal);
    if (authentication !== controller || controller.signal.aborted) return;
    boot.hidden = true;
    openCabinet(ensureSession(response));
  } catch (error) {
    if (authentication !== controller || controller.signal.aborted) return;
    const message = error instanceof ApiError && error.status === 401
      ? (restore ? '' : 'Логин или пароль не подошли.')
      : errorMessage(error);
    boot.hidden = true;
    lock(message, !restore);
  } finally {
    if (authentication === controller) {
      authentication = null;
      if (!session) setBusy(false);
    }
  }
}

auth.addEventListener('submit', event => {
  event.preventDefault();
  if (auth.reportValidity()) void authenticate(false);
});

logout.addEventListener('click', () => {
  if (!session || busy) return;
  const s = session;
  void run(s, cabinetMessage, 'Закрываем сеанс…', async () => {
    await request<null>(s, '/auth/logout', 'POST');
    lock();
    announce(loginMessage, 'Вы вышли из кабинета.');
  });
});

window.addEventListener('pagehide', () => lock('', false));
window.addEventListener('pageshow', event => {
  if (event.persisted) void authenticate(true);
});

for (const button of tabs) {
  button.addEventListener('click', () => {
    if (!session || busy) return;
    const s = session;
    const next = button.dataset.adminTab as Section | undefined;
    if (!next || next === section || !allSections.includes(next) || !permits(next, s)) return;
    setSection(next);
    announce(cabinetMessage);
    if (next === 'editorial' || next === 'media') editorial.open(next);
    else if (next === 'leads') {
      el('admin-leads-title').focus();
      void run(s, cabinetMessage, 'Загружаем заявки…', () => loadLeads(s, 1));
    } else if (next === 'tours') {
      el('admin-catalog-title').focus();
      void run(s, cabinetMessage, 'Загружаем предложения…', () => loadTours(s));
    } else {
      accounts.open(next);
    }
  });
}

async function loadTours(s: Session): Promise<void> {
  const result = await request<{ tours: Tour[] }>(s, '/tours');
  if (!Array.isArray(result.tours)) throw new ApiError(502);
  tours = result.tours.map(ensureTour);
  const current = activeTour && tours.find(t => t.slug === activeTour?.slug);
  if (!dirty && activeTour) setEditor(current || null);
  renderTours();
  announce(cabinetMessage, 'Список обновлён.');
}

refreshTours.addEventListener('click', () => {
  if (!session) return;
  const s = session;
  void run(s, cabinetMessage, 'Обновляем предложения…', () => loadTours(s));
});

function showLeadsPage(page: number): void {
  if (!session || !permits('leads', session) || page < 1) return;
  const s = session;
  void run(s, cabinetMessage, 'Загружаем заявки…', () => loadLeads(s, page));
}
refreshLeads.addEventListener('click', () => showLeadsPage(leadPage));
leadFilter.addEventListener('change', () => showLeadsPage(1));
previousLeads.addEventListener('click', () => showLeadsPage(leadPage - 1));
nextLeads.addEventListener('click', () => showLeadsPage(leadPage + 1));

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
    if (leadFilter.value && leadFilter.value !== result.lead.status) {
      card.remove();
      try {
        const page = !leadList.childElementCount && leadPage > 1 ? leadPage - 1 : leadPage;
        await loadLeads(s, page);
        announce(cabinetMessage, 'Статус сохранён. Заявка больше не подходит под фильтр.');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) throw error;
        announce(cabinetMessage, 'Статус сохранён. Не удалось обновить список.', 'error');
      }
      requestAnimationFrame(() => {
        if (session === s && !leadsPanel.hidden) leadFilter.focus();
      });
      return;
    }
    const replacement = leadCard(result.lead);
    card.replaceWith(replacement);
    announce(cabinetMessage, 'Статус сохранён.');
    // The triggering element was removed; restore focus after the busy state ends.
    requestAnimationFrame(() => {
      if (session === s && !leadsPanel.hidden) replacement.querySelector('select')?.focus();
    });
  });
});

const resetTourPage = () => { tourLimit = tourPageSize; renderTours(); };
search.addEventListener('input', resetTourPage);
tourFilter.addEventListener('change', resetTourPage);
moreTours.addEventListener('click', () => {
  const oldLimit = tourLimit;
  tourLimit += tourPageSize;
  renderTours();
  list.querySelectorAll<HTMLButtonElement>('button')[oldLimit]?.focus();
});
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

function clearTourPreview(): void {
  for (const id of ['admin-preview-title', 'admin-preview-meta', 'admin-preview-summary', 'admin-preview-description']) {
    el(id).textContent = '';
  }
  const image = el<HTMLImageElement>('admin-preview-image');
  image.hidden = true;
  image.removeAttribute('src');
}

previewTour.addEventListener('click', () => {
  if (!session || busy || !permits('tours', session)) return;
  clearTourPreview();
  el('admin-preview-title').textContent = field('title').value.trim() || 'Без названия';
  const priceValue = Number(field('priceAmount').value);
  const currency = field('priceCurrency').value;
  const price = Number.isFinite(priceValue) && priceValue > 0 && ['KGS','USD','EUR'].includes(currency)
    ? new Intl.NumberFormat('ru-KG', { style: 'currency', currency }).format(priceValue)
    : 'Цена по запросу';
  el('admin-preview-meta').textContent = [field('destination').value.trim(), field('resort').value.trim(), field('hotelName').value.trim(), field('roomCategory').value.trim(), field('departureDate').value, price]
    .filter(Boolean).join(' · ');
  el('admin-preview-summary').textContent = field('summary').value.trim();
  el('admin-preview-description').textContent = [field('description').value.trim(), field('flightInfo').value.trim(), field('bookingTerms').value.trim()].filter(Boolean).join('\n\n');
  const path = field('image').value.trim();
  if (/^\/media\/[a-z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i.test(path)) {
    const image = el<HTMLImageElement>('admin-preview-image');
    image.src = path;
    image.hidden = false;
  }
  previewDialog.showModal();
});
previewDialog.addEventListener('close', clearTourPreview);

void authenticate(true);
