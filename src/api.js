export async function api(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch('/api' + path, {
    method, signal,
    headers: { 'X-Talkisam-Request': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.status === 204) return
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(result?.error || 'The server could not complete your request.')
    error.status = response.status
    throw error
  }
  if (!result) throw new Error('The server returned an unexpected response.')
  return result
}
