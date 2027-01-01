import {
  CATEGORY_LABELS,
  countdown,
  failureMessage,
  formatClock,
  formatLiftoff,
  loadLaunches,
  matchesFilter,
  nextLaunch,
  type LaunchList,
  type LoadFailure,
  type PageLaunch,
  type TypeFilter,
} from './launch-data';

const REFRESH_MS = 6 * 60 * 1000;
const COUNTDOWN_MS = 30 * 1000;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing`);
  return found;
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string | null,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== null) node.className = className;
  node.append(...children);
  return node;
}

function notice(tone: 'neutral' | 'danger', heading: string, body: string, action?: HTMLElement): HTMLElement {
  const box = make('div', tone === 'danger' ? 'notice notice-danger' : 'notice', make('strong', null, heading), make('p', null, body));
  if (action !== undefined) {
    action.classList.add('mt-4');
    box.append(action);
  }
  return box;
}

function countdownNodes(launch: PageLaunch, className: string): Node[] {
  const left = countdown(launch, new Date());
  if (left === null) return [];
  const visible = make('span', className, left.visible);
  visible.setAttribute('aria-hidden', 'true');
  visible.dataset.net = launch.net.toISOString();
  visible.dataset.precision = launch.precision.kind;
  return [visible, make('span', 'sr-only', left.spoken)];
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);

/** Fields where "/" is a character to type, not the search shortcut. Radios and checkboxes are not. */
function takesText(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(target.type);
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);
}

function typesText(launch: PageLaunch): string {
  return [...launch.categories].map((category) => CATEGORY_LABELS[category]).join(', ');
}

function launchRow(launch: PageLaunch, index: number): HTMLLIElement {
  const liftoff = formatLiftoff(launch);
  const time = make('time', null, liftoff.date);
  time.dateTime = launch.precision.kind === 'time' ? launch.net.toISOString() : launch.net.toISOString().slice(0, 10);
  const when = make('p', 'manifest-when', time, ' ', make('small', null, liftoff.detail), ...countdownNodes(launch, 'manifest-count'));

  const details = [launch.rocket, typesText(launch)].filter((part) => part !== null && part !== '').join(' · ');
  const mission = make('p', 'manifest-mission', make('b', null, launch.name), make('span', null, details));
  const where = make('p', 'manifest-where', launch.pad ?? 'Pad not set');
  const status = make('p', 'manifest-status', launch.status ?? 'Status not set');
  status.dataset.tone = launch.tone;

  const row = make('li', 'manifest-row enter', when, mission, where, status);
  row.style.setProperty('--i', String(Math.min(index, 10)));
  return row;
}

function setUp(): void {
  const nextSection = element('next', HTMLElement);
  const nextBody = element('next-body', HTMLElement);
  const listEl = element('launch-list', HTMLOListElement);
  const count = element('list-count', HTMLElement);
  const listNotice = element('list-notice', HTMLElement);
  const clear = element('clear-filters', HTMLButtonElement);
  const search = element('search', HTMLInputElement);
  const typeFilter = element('type-filter', HTMLElement);

  let list: LaunchList | null = null;
  let loadedAt: Date | null = null;
  let filter: TypeFilter = 'all';
  let query = '';
  let loading = false;

  const renderNext = (): void => {
    nextSection.setAttribute('aria-busy', 'false');
    if (list === null) {
      nextBody.replaceChildren(make('p', 'text-fg-muted', 'Not available until launch data loads.'));
      return;
    }
    const launch = nextLaunch(list.launches, new Date());
    if (launch === null) {
      nextBody.replaceChildren(make('p', 'text-fg-muted', 'No listed launch has a confirmed day yet.'));
      return;
    }
    const liftoff = formatLiftoff(launch);
    const where = [launch.rocket, launch.pad].filter((part) => part !== null).join(' · ');
    nextBody.replaceChildren(
      make('p', 'text-subhead', launch.name),
      make('p', 'mt-1 text-ui font-normal text-fg-muted', where),
      make('p', 'mt-6 font-mono text-title tabular-nums', ...countdownNodes(launch, '')),
      make('p', 'mt-2 font-mono text-ui font-normal text-fg-muted', `${liftoff.date}, ${liftoff.detail}`),
    );
  };

  const renderList = (): void => {
    clear.hidden = filter === 'all' && query === '';
    if (list === null) return;
    listEl.setAttribute('aria-busy', 'false');

    const shown = list.launches.filter((launch) => matchesFilter(launch, filter, query));
    const loaded = list.launches.length;
    const updated = loadedAt === null ? '' : `. Updated ${formatClock(loadedAt)}`;
    if (filter === 'all' && query === '') {
      const scope = list.total > loaded ? `Next ${loaded} of ${list.total} launches` : `${loaded} ${loaded === 1 ? 'launch' : 'launches'}`;
      count.textContent = `${scope}${updated}`;
    } else {
      count.textContent = `${shown.length} of ${loaded} launches match${updated}`;
    }

    if (loaded === 0) {
      listEl.replaceChildren(
        make('li', null, notice('neutral', 'No upcoming launches', 'Launch Library 2 lists no upcoming SpaceX launches right now.')),
      );
      return;
    }
    if (shown.length === 0) {
      const reset = make('button', 'btn btn-secondary btn-sm', 'Clear filters');
      reset.type = 'button';
      reset.addEventListener('click', clearFilters);
      listEl.replaceChildren(make('li', null, notice('neutral', 'No matches', 'No loaded launch matches these filters.', reset)));
      return;
    }
    listEl.replaceChildren(...shown.map(launchRow));
  };

  const renderFailure = (failure: LoadFailure): void => {
    const message = failureMessage(failure);
    if (list === null) {
      count.textContent = 'No launches loaded';
      const retry = make('button', 'btn btn-secondary btn-sm', 'Try again');
      retry.type = 'button';
      retry.addEventListener('click', () => void load());
      listEl.setAttribute('aria-busy', 'false');
      listEl.replaceChildren(make('li', null, notice('danger', 'Launch data did not load', message, retry)));
      renderNext();
      return;
    }
    const since = loadedAt === null ? '' : ` Showing launches loaded at ${formatClock(loadedAt)}.`;
    listNotice.replaceChildren(make('div', 'mb-4', notice('danger', 'Refresh failed', `${message}${since}`)));
  };

  const load = async (): Promise<void> => {
    if (loading) return;
    loading = true;
    if (list === null) {
      listEl.setAttribute('aria-busy', 'true');
      count.textContent = 'Loading launches from Launch Library 2';
    }
    const result = await loadLaunches((url) => fetch(url, { headers: { Accept: 'application/json' } }));
    loading = false;
    if (!result.ok) {
      renderFailure(result.failure);
      return;
    }
    list = result.list;
    loadedAt = new Date();
    listNotice.replaceChildren();
    renderNext();
    renderList();
  };

  const clearFilters = (): void => {
    filter = 'all';
    query = '';
    search.value = '';
    const all = typeFilter.querySelector<HTMLInputElement>('input[value="all"]');
    if (all !== null) all.checked = true;
    renderList();
  };

  typeFilter.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement) {
      filter = event.target.value as TypeFilter;
      renderList();
    }
  });

  let searchTimer: number | undefined;
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      query = search.value;
      renderList();
    }, 150);
  });

  clear.addEventListener('click', () => {
    clearFilters();
    search.focus();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    if (takesText(event.target)) return;
    event.preventDefault();
    search.focus();
  });

  window.setInterval(() => {
    if (!document.hidden) void load();
  }, REFRESH_MS);

  window.setInterval(() => {
    if (document.hidden || list === null) return;
    renderNext();
    for (const node of document.querySelectorAll<HTMLElement>('.manifest-count[data-net]')) {
      const kind = node.dataset.precision;
      const net = node.dataset.net;
      if (net === undefined || (kind !== 'time' && kind !== 'day')) continue;
      const left = countdown({ net: new Date(net), precision: { kind } }, new Date());
      if (left === null) continue;
      node.textContent = left.visible;
      const spoken = node.nextElementSibling;
      if (spoken !== null) spoken.textContent = left.spoken;
    }
  }, COUNTDOWN_MS);

  void load();
}

setUp();
