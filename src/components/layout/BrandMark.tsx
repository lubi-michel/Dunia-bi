/**
 * Logo DUNIA BI — même tracé que `src-tauri/icons/dunia-favicon-white.svg`
 * (source : `scripts/make_icon.py`). `fill="currentColor"` permet de l'associer
 * à la couleur du texte, donc de rester lisible dans les deux thèmes.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 261.49 292.96"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M261.49,145.86c.33,80.87-65.2,146.81-145.93,147.1H9.07c-5.01,0-9.07-4.06-9.07-9.07h0c0-28.13,22.8-50.93,50.93-50.93h62.98c47.61,0,87.11-38.01,87.58-85.61.47-48.08-38.5-87.35-86.48-87.35h-34.69c-11.22,0-20.31,9.09-20.31,20.31v127.9c0,5.01-4.06,9.07-9.07,9.07h0C22.81,217.28,0,194.47,0,166.34v-90.91c0-10.73,8.7-19.43,19.43-19.43h21.16c10.73,0,19.43-8.7,19.43-19.43v-17.15C60.01,8.7,68.71,0,79.44,0h34.16c80.89,0,147.56,64.98,147.89,145.86Z" />
    </svg>
  );
}
