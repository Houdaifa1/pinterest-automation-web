// Copies text that may still be loading. Safari only allows this when the copy
// starts in the same moment as the press, so it gets a promise.
export async function copyText(text: string | Promise<string>) {
  if (typeof text !== "string" && typeof ClipboardItem !== "undefined")
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": text.then(
            (value) => new Blob([value], { type: "text/plain" }),
          ),
        }),
      ]);
      return;
    } catch {
      // Older browsers do not take a promise. Try the plain way.
    }
  await navigator.clipboard.writeText(await text);
}
