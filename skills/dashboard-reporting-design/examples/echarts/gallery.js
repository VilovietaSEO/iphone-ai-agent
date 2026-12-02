(() => {
  const byId = id => document.getElementById(id);
  const gallery = byId('gallery');
  const filter = byId('category');
  const detail = byId('detail');
  const plot = byId('plot');
  const status = byId('status');
  if (!window.echarts) {
    status.classList.remove('sr-only');
    status.textContent = 'ECharts could not load.';
    return;
  }

  const recipes = window.dashboardRecipes;
  const cards = new Map();
  const observer = new ResizeObserver(entries => {
    entries.forEach(({ target }) => {
      if (target.clientWidth) echarts.getInstanceByDom(target)?.resize();
    });
  });

  function draw(element, recipe, preview) {
    const chart = echarts.getInstanceByDom(element) || echarts.init(element, null, { renderer: 'svg' });
    const options = recipe.option(recipe.rows);
    if (options.legend) options.legend = { ...options.legend, show: false };
    if (preview) {
      options.tooltip = { show: false };
      if (options.visualMap) options.visualMap = { ...options.visualMap, show: false };
      if (options.grid && recipe.upstream === 'heatmap-cartesian') options.grid.bottom = 24;
    }
    if (options.grid && options.legend) options.grid = { ...options.grid, top: 18 };
    chart.setOption({
      animation: false,
      color: ['#175cd3', '#087f79', '#a45412', '#775ac6', '#d9427c'],
      textStyle: { fontFamily: 'system-ui, sans-serif', color: '#41546b' },
      tooltip: { confine: true },
      ...options,
      aria: { enabled: !preview, label: { description: recipe.summary } }
    }, { notMerge: true });
    observer.observe(element);
    chart.resize();
  }

  for (const category of new Set(Object.values(recipes).map(recipe => recipe.category))) {
    filter.add(new Option(category, category));
  }
  for (const [id, recipe] of Object.entries(recipes)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.id = 'card-' + id;
    card.className = 'gallery-card';
    card.setAttribute('aria-haspopup', 'dialog');
    const title = document.createElement('span');
    title.className = 'card-title';
    title.textContent = recipe.title;
    const preview = document.createElement('span');
    preview.className = 'card-plot';
    preview.setAttribute('aria-hidden', 'true');
    card.append(title, preview);
    gallery.append(card);
    cards.set(id, { card, preview });
    card.addEventListener('click', () => {
      lastCard = card;
      location.hash = id;
    });
  }

  function renderGallery() {
    let visible = 0;
    for (const [id, { card, preview }] of cards) {
      const recipe = recipes[id];
      card.hidden = Boolean(filter.value && recipe.category !== filter.value);
      if (!card.hidden) {
        visible += 1;
        if (!echarts.getInstanceByDom(preview)) draw(preview, recipe, true);
      }
    }
    status.textContent = visible + ' charts shown';
  }

  function renderTable(recipe) {
    const table = byId('values');
    table.replaceChildren();
    const heading = table.createTHead().insertRow();
    for (const label of recipe.columns) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label.replace(/%$/, ' (%)');
      heading.append(cell);
    }
    const body = table.createTBody();
    for (const row of recipe.rows) {
      const tr = body.insertRow();
      row.forEach((value, index) => {
        const cell = tr.insertCell();
        if (typeof value === 'number') cell.className = 'numeric';
        cell.textContent = value === null ? 'Missing' : value;
        if (typeof value === 'number' && recipe.columns[index].endsWith('%')) {
          cell.textContent += '%';
        }
      });
    }
  }

  let lastCard;
  function syncDetail() {
    const id = location.hash.slice(1);
    if (!Object.hasOwn(recipes, id)) {
      if (detail.open) detail.close();
      return;
    }
    const recipe = recipes[id];
    byId('widget-title').textContent = recipe.title;
    byId('widget-summary').textContent = recipe.summary;
    byId('use').textContent = recipe.use;
    byId('avoid').textContent = recipe.avoid;
    byId('upstream').href = 'https://echarts.apache.org/examples/en/editor.html?c=' + recipe.upstream;
    byId('data-details').open = false;
    plot.dataset.compact = String(Boolean(recipe.compact));
    renderTable(recipe);
    if (!detail.open) detail.showModal();
    draw(plot, recipe, false);
    detail.scrollTop = 0;
  }

  detail.addEventListener('close', () => {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    const target = lastCard && !lastCard.hidden ? lastCard : filter;
    target.focus({ preventScroll: true });
  });
  filter.addEventListener('change', renderGallery);
  addEventListener('hashchange', syncDetail);
  renderGallery();
  syncDetail();
})();
