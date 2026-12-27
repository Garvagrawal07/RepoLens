export async function readPostSse<T>(
  url: string,
  body: Record<string, unknown>,
  onEvent: (event: T) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status}).`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Keep default message
    }
    throw new Error(message);
  }

  if (!res.body) {
    throw new Error('Server response stream was unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';

    for (const chunk of chunks) {
      const lines = chunk.split('\n');
      for (const line of lines) {
        if (line.startsWith('data:')) {
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;
          const parsed = JSON.parse(rawJson) as T;
          onEvent(parsed);
        }
      }
    }
  }

  if (buffer.trim().startsWith('data:')) {
    const rawJson = buffer.trim().slice(5).trim();
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as T;
      onEvent(parsed);
    }
  }
}
