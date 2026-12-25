async function localRequest(endpoint: 'tags' | 'generate', body?: object) {
  try {
    const response = await fetch('http://127.0.0.1:11434/api/' + endpoint, {
      method: body ? 'POST' : 'GET', redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(body ? 120000 : 5000)
    })
    if (!response.ok) throw new Error()
    return await response.json()
  } catch {
    throw new Error('Ollama yanıt vermedi. Yerel sunucuyu ve yüklü modeli kontrol et.')
  }
}

export async function localModels(): Promise<string[]> {
  const data = await localRequest('tags') as { models?: unknown }
  if (!Array.isArray(data?.models)) throw new Error('Ollama model listesi okunamadı.')
  return data.models.flatMap(item => {
    const name = item?.name
    return typeof name === 'string' && name.length <= 200 && !item.remote_host && !item.remote_model && !/cloud/i.test(name) ? [name] : []
  })
}

export async function localAnswer(model: string, prompt: string) {
  if (!prompt.trim() || !(await localModels()).includes(model)) throw new Error('Yerel bir model seç ve mesaj yaz.')
  const data = await localRequest('generate', { model, prompt, stream: false }) as { response?: unknown }
  if (typeof data?.response !== 'string' || !data.response.trim()) throw new Error('Model boş yanıt verdi.')
  return data.response.slice(0, 60000)
}
