// Loaded ahead of the tap, because Safari only allows copying right after one.
const button = document.getElementById('copy');
const line = document.getElementById('copied');
try {
  const response = await fetch('stress-widget.txt');
  if (!response.ok) throw new Error();
  const script = await response.text();
  button.disabled = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(script);
      line.textContent = 'Copied. Now paste it into Scriptable.';
    } catch {
      line.textContent = 'Copying was blocked. Please allow it and tap again.';
    }
  });
} catch {
  line.textContent = 'The script could not be loaded. Please reload this page.';
}
