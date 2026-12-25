// A pinned search field can be edited several screens into a list. Reveal the
// first match without jumping back through the controls above the search.
export function revealResults(filters: HTMLElement) {
  const pane = filters.closest('.desk-scroll')
  const first = filters.nextElementSibling ?? filters.parentElement?.nextElementSibling
  if (!pane || !first) return
  const offset = first.getBoundingClientRect().top - filters.getBoundingClientRect().bottom
  if (offset < 0) pane.scrollBy({ top: offset, behavior: 'instant' })
}
