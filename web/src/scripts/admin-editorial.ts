type Request = <T>(path: string, method?: string, payload?: unknown) => Promise<T>;
type Mode = 'editorial' | 'media';
type MessageKind = 'success' | 'error' | 'pending';
type Options = {
  run(target: HTMLElement, pending: string, action: (request: Request) => Promise<void>): void;
  announce(target: HTMLElement, message?: string, kind?: MessageKind): void;
};

const collections = ['articles', 'reviews', 'destinations', 'resorts', 'hotels', 'services'] as const;
type Collection = typeof collections[number];
const fields = ['slug', 'title', 'summary', 'body', 'image', 'seoTitle', 'seoDescription', 'source'] as const;
type Content = Record<typeof fields[number], string> & { published: boolean; permissionConfirmed: boolean };
type Item = Content & { id: number; updatedAt: string };
type Media = { id: number; name: string; url: string; contentType: string; width: number; height: number };

const element = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error('Editorial interface could not initialize');
  return node as T;
};

const asCollection = (s: string): s is Collection => collections.some(x => x === s);

function ensureEditorial(item: Item | undefined): Item {
  if (!item || typeof item.slug !== 'string' || typeof item.title !== 'string') {
    throw new Error('Invalid content response');
  }
  return item;
}

function permittedMedia(item: Media | undefined): item is Media {
  return !!item && typeof item.url === 'string' && /^\/media\/[a-f0-9]{32}\.(jpg|png)$/.test(item.url);
}

export function mountEditorial({ run, announce }: Options) {
  const contentPanel = element('admin-editorial');
  const mediaPanel = element('admin-media');
  const form = element<HTMLFormElement>('admin-content-form');
  const fieldsets = Array.from(form.querySelectorAll('fieldset'));
  const collectionSelect = element<HTMLSelectElement>('admin-collection');
  const add = element<HTMLButtonElement>('admin-new-content');
  const refreshContent = element<HTMLButtonElement>('admin-refresh-content');
  const contentList = element('admin-content-list');
  const contentEmpty = element('admin-content-empty');
  const label = element('admin-content-title');
  const state = element('admin-content-state');
  const message = element('admin-content-message');
  const save = element<HTMLButtonElement>('admin-content-save');
  const publish = element<HTMLButtonElement>('admin-content-publish');
  const unpublish = element<HTMLButtonElement>('admin-content-unpublish');
  const remove = element<HTMLButtonElement>('admin-content-delete');
  const toPreview = element<HTMLButtonElement>('admin-preview-content');
  const preview = element<HTMLDialogElement>('admin-content-preview');
  const permission = element<HTMLInputElement>('admin-content-permission');
  const permissionRow = element('admin-content-permission-row');
  const mediaForm = element<HTMLFormElement>('admin-media-form');
  const mediaFile = element<HTMLInputElement>('admin-media-file');
  const mediaUpload = element<HTMLButtonElement>('admin-media-upload');
  const refreshMedia = element<HTMLButtonElement>('admin-refresh-media');
  const mediaList = element('admin-media-list');
  const mediaEmpty = element('admin-media-empty');
  const mediaMessage = element('admin-media-message');

  let collection: Collection = 'articles';
  let items: Item[] = [];
  let active: Item | null = null;
  let dirty = false;
  let busy = false;
  let photos: Media[] = [];

  const control = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
  const endpoint = (slug?: string) => '/content/' + collection + (slug ? '/' + encodeURIComponent(slug) : '');

  function stateFor(item: Item | null): string {
    return item ? (item.published ? 'Опубликован' : 'Черновик') : 'Не сохранён';
  }

  function changeAllowed(): boolean {
    return !dirty || window.confirm('Не сохранять изменения в этом материале?');
  }

  function setBusy(value: boolean): void {
    busy = value;
    collectionSelect.disabled = add.disabled = refreshContent.disabled = value;
    for (const f of fieldsets) f.disabled = value;
    save.disabled = publish.disabled = unpublish.disabled = remove.disabled = toPreview.disabled = value;
    mediaFile.disabled = mediaUpload.disabled = refreshMedia.disabled = value;
    for (const b of [...contentList.querySelectorAll('button'), ...mediaList.querySelectorAll('button')]) b.disabled = value;
  }

  function setSelection(item: Item | null, focus = false): void {
    active = item;
    form.reset();
    for (const key of fields) {
      const input = control(key);
      input.value = item?.[key] ?? '';
      input.removeAttribute('aria-invalid');
    }
    permission.checked = !!item?.permissionConfirmed;
    permission.removeAttribute('aria-invalid');
    permissionRow.hidden = collection !== 'reviews';
    control('slug').readOnly = !!item;
    label.textContent = item?.title ?? 'Новый материал';
    state.textContent = stateFor(item);
    state.dataset.state = item?.published ? 'published' : 'draft';
    save.textContent = item?.published ? 'Сохранить изменения' : 'Сохранить черновик';
    publish.hidden = !!item?.published;
    unpublish.hidden = !item?.published;
    remove.hidden = !item;
    dirty = false;
    announce(message);
    for (const row of contentList.querySelectorAll('button')) {
      row.setAttribute('aria-pressed', String(row.dataset.slug === item?.slug));
    }
    if (focus) label.focus();
  }

  function renderList(): void {
    contentList.replaceChildren(...items.map(item => {
      const row = document.createElement('button');
      row.className = 'admin-record';
      row.type = 'button';
      row.dataset.slug = item.slug;
      row.disabled = busy;
      row.setAttribute('aria-pressed', String(item.slug === active?.slug));
      const name = document.createElement('strong');
      name.textContent = item.title;
      const badge = document.createElement('span');
      badge.className = 'admin-tag';
      badge.dataset.state = item.published ? 'published' : 'draft';
      badge.textContent = stateFor(item);
      row.append(name, badge);
      return row;
    }));
    contentEmpty.textContent = items.length ? '' : 'В этом разделе пока нет материалов.';
  }

  function replace(item: Item): void {
    const index = items.findIndex(i => i.slug === item.slug);
    if (index < 0) items.unshift(item);
    else items.splice(index, 1, item);
    setSelection(item, true);
    renderList();
  }

  function loadContent(): void {
    run(message, 'Загружаем материалы…', async request => {
      const result = await request<{ items: Item[] }>(endpoint());
      if (!Array.isArray(result.items)) throw new Error('Invalid content list');
      items = result.items.map(ensureEditorial);
      if (!dirty && active) setSelection(items.find(x => x.slug === active?.slug) ?? null);
      renderList();
      announce(message);
    });
  }

  function collect(makePublic: boolean): Content | null {
    const value = (name: typeof fields[number]) => control(name).value.trim();
    const content: Content = {
      slug: value('slug'), title: value('title'), summary: value('summary'), body: value('body'),
      image: value('image'), seoTitle: value('seoTitle'), seoDescription: value('seoDescription'), source: value('source'),
      published: makePublic, permissionConfirmed: collection === 'reviews' && permission.checked,
    };
    if (makePublic) {
      let issue: [HTMLInputElement | HTMLTextAreaElement, string] | undefined;
      if (!content.source) issue = [control('source'), 'Укажите подтверждающий источник.'];
      else if (!content.summary && !content.body) issue = [control('body'), 'Добавьте текст материала.'];
      else if (collection === 'reviews' && !content.permissionConfirmed) issue = [permission, 'Подтвердите разрешение клиента.'];
      if (issue) {
        const [input, text] = issue;
        input.setAttribute('aria-invalid', 'true');
        announce(message, text, 'error');
        input.focus();
        return null;
      }
    }
    return content;
  }

  function renderMedia(): void {
    mediaList.replaceChildren(...photos.map((photo, index) => {
      const figure = document.createElement('article');
      figure.className = 'admin-media-card';
      const thumbnail = document.createElement('img');
      thumbnail.src = photo.url;
      thumbnail.alt = '';
      thumbnail.loading = 'lazy';
      thumbnail.decoding = 'async';
      thumbnail.width = photo.width || 0;
      thumbnail.height = photo.height || 0;
      const title = document.createElement('h3');
      title.textContent = photo.name || 'Фото';
      const size = document.createElement('p');
      size.className = 'admin-muted';
      size.textContent = photo.width + ' × ' + photo.height + ' px';
      const label = document.createElement('label');
      label.className = 'admin-field';
      label.htmlFor = 'admin-photo-path-' + index;
      const labelText = document.createElement('span');
      labelText.textContent = 'Путь к изображению';
      const path = document.createElement('input');
      path.id = label.htmlFor;
      path.type = 'text';
      path.value = photo.url;
      path.readOnly = true;
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'admin-button admin-button--outline';
      copy.textContent = 'Скопировать путь';
      copy.disabled = busy;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(photo.url);
          announce(mediaMessage, 'Путь скопирован.');
        } catch {
          path.focus();
          path.select();
          announce(mediaMessage, 'Путь выделен. Скопируйте его обычной командой.', 'pending');
        }
      });
      label.append(labelText, path);
      figure.append(thumbnail, title, size, label, copy);
      return figure;
    }));
    mediaEmpty.textContent = photos.length ? '' : 'Пока нет загруженных изображений.';
  }

  function loadMedia(): void {
    run(mediaMessage, 'Загружаем список фото…', async request => {
      const result = await request<{ items: Media[] }>('/media');
      if (!Array.isArray(result.items)) throw new Error('Invalid media list');
      photos = result.items.filter(permittedMedia);
      renderMedia();
      announce(mediaMessage);
    });
  }

  collectionSelect.addEventListener('change', () => {
    const next = collectionSelect.value;
    if (!asCollection(next) || !changeAllowed()) {
      collectionSelect.value = collection;
      return;
    }
    collection = next;
    items = [];
    contentList.replaceChildren();
    contentEmpty.textContent = '';
    setSelection(null);
    loadContent();
  });
  add.addEventListener('click', () => { if (!busy && changeAllowed()) setSelection(null, true); });
  refreshContent.addEventListener('click', loadContent);
  contentList.addEventListener('click', event => {
    if (busy || !(event.target instanceof Element)) return;
    const slug = event.target.closest<HTMLButtonElement>('button[data-slug]')?.dataset.slug;
    const item = items.find(x => x.slug === slug);
    if (!item) return;
    if (item.slug === active?.slug && item.updatedAt === active.updatedAt) label.focus();
    else if (changeAllowed()) setSelection(item, true);
  });
  form.addEventListener('input', event => {
    dirty = true;
    if (event.target instanceof HTMLElement) event.target.removeAttribute('aria-invalid');
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    const editing = active;
    if (editing && !items.some(x => x.slug === editing.slug && x.updatedAt === editing.updatedAt)) {
      announce(message, 'Материал изменился. Выберите его заново перед сохранением.', 'error');
      return;
    }
    const input = collect(!!editing?.published || event.submitter === publish);
    if (!input) return;
    run(message, 'Сохраняем материал…', async request => {
      const result = await request<{ item: Item }>(endpoint(editing?.slug), editing ? 'PUT' : 'POST', input);
      const saved = ensureEditorial(result.item);
      replace(saved);
      announce(message, saved.published ? 'Материал опубликован.' : 'Черновик материала сохранён.');
    });
  });
  unpublish.addEventListener('click', () => {
    if (busy || !active?.published || !changeAllowed()) return;
    const path = endpoint(active.slug);
    run(message, 'Снимаем материал с публикации…', async request => {
      const current = ensureEditorial((await request<{ item: Item }>(path)).item);
      const { id: _id, updatedAt: _updatedAt, ...values } = current;
      const result = await request<{ item: Item }>(path, 'PUT', { ...values, published: false });
      const saved = ensureEditorial(result.item);
      if (saved.published) throw new Error('Server did not unpublish');
      replace(saved);
      announce(message, 'Материал снят с публикации.');
    });
  });
  remove.addEventListener('click', () => {
    if (busy || !active || !window.confirm('Удалить материал из кабинета и убрать с сайта?')) return;
    const slug = active.slug;
    run(message, 'Удаляем материал…', async request => {
      await request<null>(endpoint(slug), 'DELETE');
      items = items.filter(i => i.slug !== slug);
      setSelection(null, true);
      renderList();
      announce(message, 'Материал удалён.');
    });
  });

  function renderPreview(): void {
    element('admin-content-preview-title').textContent = control('title').value.trim() || 'Без названия';
    element('admin-content-preview-summary').textContent = control('summary').value.trim();
    element('admin-content-preview-body').textContent = control('body').value.trim();
  }

  function clearPreview(): void {
    for (const id of ['admin-content-preview-title', 'admin-content-preview-summary', 'admin-content-preview-body']) element(id).textContent = '';
  }

  toPreview.addEventListener('click', () => {
    if (busy) return;
    renderPreview();
    preview.showModal();
  });
  preview.addEventListener('close', clearPreview);

  refreshMedia.addEventListener('click', loadMedia);
  mediaForm.addEventListener('submit', event => {
    event.preventDefault();
    const photo = mediaFile.files?.item(0);
    if (!photo || busy) return;
    if (!['image/jpeg', 'image/png'].includes(photo.type) || photo.size < 1 || photo.size > 4 * 1024 * 1024) {
      announce(mediaMessage, 'Выберите JPEG или PNG размером до 4 МБ.', 'error');
      mediaFile.focus();
      return;
    }
    if (Array.from(photo.name).length > 120) {
      announce(mediaMessage, 'Сократите имя файла до 120 символов и выберите его снова.', 'error');
      mediaFile.focus();
      return;
    }
    run(mediaMessage, 'Загружаем фото…', async request => {
      const result = await request<{ media: Media }>('/media?name=' + encodeURIComponent(photo.name), 'POST', photo);
      if (!permittedMedia(result.media)) throw new Error('Invalid media response');
      photos = [result.media, ...photos.filter(i => i.id !== result.media.id)];
      mediaForm.reset();
      renderMedia();
      announce(mediaMessage, 'Фото загружено. Скопируйте путь из первой карточки.');
    });
  });

  function clear(): void {
    if (preview.open) preview.close();
    clearPreview();
    collection = 'articles';
    collectionSelect.value = collection;
    items = [];
    photos = [];
    contentList.replaceChildren();
    mediaList.replaceChildren();
    contentEmpty.textContent = '';
    mediaEmpty.textContent = '';
    setSelection(null);
    mediaForm.reset();
    announce(mediaMessage);
  }

  function show(mode?: Mode): void {
    contentPanel.hidden = mode !== 'editorial';
    mediaPanel.hidden = mode !== 'media';
  }

  function open(mode: Mode): void {
    if (mode === 'editorial') {
      element('admin-content-list-title').focus();
      loadContent();
    } else {
      element('admin-media-title').focus();
      loadMedia();
    }
  }

  return { setBusy, show, open, clear };
}
