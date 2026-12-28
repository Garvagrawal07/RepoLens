// Reads a response body only as far as needed, then stops the download.
export async function readTextCapped(
  res: Response,
  maxChars: number
): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: '', truncated: false };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';

  while (text.length <= maxChars) {
    const { done, value } = await reader.read();
    if (done) {
      text += decoder.decode();
      return { text: text.slice(0, maxChars), truncated: text.length > maxChars };
    }
    text += decoder.decode(value, { stream: true });
  }

  await reader.cancel();
  return { text: text.slice(0, maxChars), truncated: true };
}
