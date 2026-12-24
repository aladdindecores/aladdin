import { SUPPORT_PHONE, SUPPORT_PHONE_E164 } from "@/features/contact/details";

const PARTS = new RegExp(`(\\*\\*[^*]+\\*\\*|[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+|(?:https?:\\/\\/)?aladdindecore\\.com[\\w\\/-]*|${SUPPORT_PHONE})`);

/** Legal copy as text: `**strong**` parts, working email and phone links, and left-to-right web addresses inside Arabic. */
export function LegalText({ text }: { text: string }) {
  // split() with one capture group puts the matches at the odd positions
  return text.split(PARTS).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.includes("@")) return <a key={i} data-inline dir="ltr" href={`mailto:${part}`}>{part}</a>;
    if (part === SUPPORT_PHONE) return <a key={i} data-inline dir="ltr" href={`tel:${SUPPORT_PHONE_E164}`}>{part}</a>;
    return <bdi key={i} dir="ltr">{part}</bdi>;
  });
}
