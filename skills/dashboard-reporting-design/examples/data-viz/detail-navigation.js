(() => {
  const category = new URLSearchParams(location.search).get('category');
  const back = document.querySelector('.example-meta a');
  if (category && back) {
    const url = new URL(back.href);
    url.searchParams.set('category', category);
    back.href = url.href;
  }
})();
