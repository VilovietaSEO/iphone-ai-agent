(() => {
  const filter = document.getElementById('category');
  const status = document.getElementById('status');
  const cards = Array.from(document.querySelectorAll('.gallery-card'));
  const categories = new Set(cards.flatMap(card => card.dataset.tags.split('|')));
  for (const category of categories) filter.add(new Option(category, category));

  const url = new URL(location.href);
  const initialCategory = url.searchParams.get('category');
  if (categories.has(initialCategory)) filter.value = initialCategory;

  function render() {
    let count = 0;
    for (const card of cards) {
      card.hidden = Boolean(filter.value && !card.dataset.tags.split('|').includes(filter.value));
      const detailUrl = new URL(card.href);
      if (filter.value) detailUrl.searchParams.set('category', filter.value);
      else detailUrl.searchParams.delete('category');
      card.href = detailUrl.href;
      if (!card.hidden) count += 1;
    }
    status.textContent = count + ' charts shown';
  }

  filter.addEventListener('change', () => {
    if (filter.value) url.searchParams.set('category', filter.value);
    else url.searchParams.delete('category');
    url.hash = '';
    history.replaceState(null, '', url.href);
    render();
  });
  render();
})();
