export function isLocalPreview(key: string, value: string) {
  return (
    import.meta.env.DEV &&
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
    new URLSearchParams(location.search).get(key) === value
  )
}

export function isLocalWalk() {
  return isLocalPreview('walk', 'udaipur')
}
