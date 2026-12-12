import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

/**
 * Tag yang boleh muncul di artikel. Daftar ini menutup semua tag yang bisa
 * menjalankan skrip (script, iframe, object, embed, form, svg, dll).
 */
const ALLOWED_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "a",
  "img",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "ins",
  "mark",
  "small",
  "sub",
  "sup",
  "code",
  "pre",
  "kbd",
  "samp",
  "var",
  "blockquote",
  "ul",
  "ol",
  "li",
  "hr",
  "br",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "figure",
  "figcaption",
  "div",
  "span",
  "details",
  "summary",
  "input",
];

/**
 * Konfigurasi sanitasi. Semua event handler (onclick, onerror, ...) dan
 * atribut style dibuang, begitu juga URL dengan skema berbahaya seperti
 * `javascript:`.
 */
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    a: ["href", "name", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading"],
    th: ["align", "colspan", "rowspan", "scope"],
    td: ["align", "colspan", "rowspan"],
    // Checkbox pada task list GFM
    input: ["type", "checked", "disabled"],
    h1: ["id"],
    h2: ["id"],
    h3: ["id"],
    h4: ["id"],
    h5: ["id"],
    h6: ["id"],
  },
  // Kelas hanya untuk penanda bahasa pada blok kode, mis. `language-ts`.
  allowedClasses: {
    code: ["language-*"],
    pre: ["language-*"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
};

/**
 * Membersihkan HTML hasil markdown agar HTML mentah di dalam artikel tidak
 * bisa menjalankan skrip di peramban pembaca.
 */
export function sanitizeHtmlForPost(html: string): string {
  if (!html) return "";
  return sanitizeHtml(html, SANITIZE_OPTIONS);
}

/**
 * Menghitung estimasi waktu membaca artikel dalam satuan menit.
 * Asumsi kecepatan baca rata-rata 200 kata per menit.
 */
export function calculateReadingTime(content: string): number {
  if (!content) return 1;
  const wordCount = content.trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.ceil(wordCount / 200);
  return Math.max(1, minutes);
}

/**
 * Mengubah markdown menjadi HTML aman untuk rendering artikel blog.
 * HTML mentah dari penulis dibersihkan sebelum dikirim ke halaman.
 */
export async function parseMarkdownToHtml(markdownContent: string): Promise<string> {
  if (!markdownContent) return "";

  // Konfigurasi marked dasar
  marked.setOptions({
    gfm: true,
    breaks: true,
  });

  const rawHtml = await marked.parse(markdownContent);
  return sanitizeHtmlForPost(rawHtml);
}

/**
 * Membuat slug URL ramah SEO dari judul teks
 */
export function generateSlug(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
