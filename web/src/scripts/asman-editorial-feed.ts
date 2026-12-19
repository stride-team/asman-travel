type Feed = "articles" | "reviews";

interface CatalogEntry {
  slug: string;
  title: string;
  summary: string;
  body: string;
  image: string;
}

function readString(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function readEntry(input: unknown): CatalogEntry | null {
  if (typeof input !== "object" || input === null) return null;
  const record = input as Record<string, unknown>;
  const slug = readString(record.slug, 100);
  const title = readString(record.title, 160);
  const summary = readString(record.summary, 640);
  const body = readString(record.body, 24_000);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !title || (!summary && !body)) return null;
  const image = readString(record.image, 300);
  return {
    slug,
    title,
    summary,
    body,
    image: /^\/media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:avif|webp|png|jpe?g)$/i.test(image) ? image : "",
  };
}

function formatCopy(target: HTMLElement, copy: string) {
  for (const line of copy.split(/\r?\n\s*\r?\n/)) {
    if (!line.trim()) continue;
    const text = document.createElement("p");
    text.textContent = line.trim();
    target.append(text);
  }
}

function toCard(entry: CatalogEntry, kind: Feed) {
  const card = document.createElement("article");
  card.className = "ed-cms-card";
  const header = document.createElement("h3");
  header.textContent = entry.title;
  card.append(header);
  if (kind === "articles" && entry.summary && entry.summary !== entry.body) formatCopy(card, entry.summary);
  if (kind === "articles" && entry.body) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Читать статью";
    summary.setAttribute("aria-label", `Читать статью: ${entry.title}`);
    details.append(summary);
    if (entry.image) {
      const photo = document.createElement("img");
      photo.src = entry.image;
      photo.alt = "";
      photo.loading = "lazy";
      photo.decoding = "async";
      details.append(photo);
    }
    formatCopy(details, entry.body);
    card.append(details);
  } else if (kind === "reviews") {
    const quote = document.createElement("blockquote");
    formatCopy(quote, entry.body || entry.summary);
    card.append(quote);
  }
  return card;
}

export async function loadEditorialFeed(section: HTMLElement) {
  if (section.dataset.editorialReady) return;
  const kind = section.dataset.editorialFeed;
  if (kind !== "articles" && kind !== "reviews") return;
  const list = section.querySelector<HTMLElement>("[data-editorial-feed-list]");
  if (!list) return;
  section.dataset.editorialReady = "1";
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(`/api/v1/${kind}`, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!response.ok) return;
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || !("items" in data) || !Array.isArray(data.items)) return;

    const seen = new Set(section.dataset.editorialExclude?.split(" ") ?? []);
    const cards = document.createDocumentFragment();
    for (const item of data.items.slice(0, 80)) {
      const entry = readEntry(item);
      if (!entry || seen.has(entry.slug)) continue;
      seen.add(entry.slug);
      cards.append(toCard(entry, kind));
    }
    if (!cards.childElementCount) return;
    list.replaceChildren(cards);
    section.hidden = false;
  } catch {
    // These are supplemental sections: the static guides and source links remain usable.
  } finally {
    window.clearTimeout(timer);
  }
}
