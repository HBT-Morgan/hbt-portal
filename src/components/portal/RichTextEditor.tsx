import { EditorContent, Node, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { useRef } from "react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Quote, Unlink } from "lucide-react";
import { sanitizeLessonHtml, safeHref } from "@/lib/lesson-content";

/** Image block: <figure><img><figcaption?></figure>. */
const Figure = Node.create({
  name: "figure", group: "block", atom: true, draggable: true,
  addAttributes: () => ({ src: { default: null }, alt: { default: "" }, caption: { default: "" }, width: { default: null }, height: { default: null } }),
  parseHTML: () => [
    { tag: "figure", getAttrs: (el) => {
      const img = (el as HTMLElement).querySelector("img");
      if (!img) return false;
      return { src: img.getAttribute("src"), alt: img.getAttribute("alt") ?? "", width: img.getAttribute("width"), height: img.getAttribute("height"), caption: (el as HTMLElement).querySelector("figcaption")?.textContent ?? "" };
    } },
    { tag: "img[src]", getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute("src"), alt: (el as HTMLElement).getAttribute("alt") ?? "", width: (el as HTMLElement).getAttribute("width"), height: (el as HTMLElement).getAttribute("height") }) },
  ],
  renderHTML: ({ node }) => {
    const a = node.attrs as { src: string; alt: string; caption: string; width: string | null; height: string | null };
    const img: [string, Record<string, string>] = ["img", { src: a.src, alt: a.alt, ...(a.width ? { width: String(a.width) } : {}), ...(a.height ? { height: String(a.height) } : {}) }];
    return a.caption ? ["figure", {}, img, ["figcaption", {}, a.caption]] : ["figure", {}, img];
  },
});

export type UploadedImage = { src: string; width: number; height: number };

export function RichTextEditor({ value, onChange, onImage }: {
  value: string; onChange: (html: string) => void;
  /** Uploads an image file and returns a displayable URL; null when it failed. */
  onImage?: (file: File) => Promise<UploadedImage | null>;
}) {
  const imgInput = useRef<HTMLInputElement>(null);
  const edRef = useRef<Editor | null>(null);
  async function insertImages(files: File[]) {
    if (!onImage) return;
    for (const file of files.filter((f) => f.type.startsWith("image/"))) {
      const up = await onImage(file);
      if (!up || !edRef.current) continue;
      const alt = window.prompt("Describe this image for people using screen readers (alt text):", "") ?? "";
      const caption = window.prompt("Optional caption shown under the image (leave blank for none):", "") ?? "";
      edRef.current.chain().focus().insertContent({ type: "figure", attrs: { src: up.src, alt: alt.trim(), caption: caption.trim(), width: up.width, height: up.height } }).run();
    }
  }
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false, codeBlock: false, strike: false, horizontalRule: false, underline: false,
        link: {
          openOnClick: false, autolink: true, defaultProtocol: "https",
          HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
        },
      }),
      Figure,
    ],
    content: value,
    editorProps: {
      attributes: { class: "lesson-prose min-h-[180px] px-3 py-2 focus:outline-none", "aria-label": "Written content" },
      // Word / Google Docs: keep bold, italics, headings, lists, links; drop the rest.
      transformPastedHTML: (html) => sanitizeLessonHtml(html),
      handlePaste: (_v, e) => {
        const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length || !onImage) return false;
        void insertImages(files); return true;
      },
      handleDrop: (_v, e) => {
        const files = [...((e as DragEvent).dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length || !onImage) return false;
        e.preventDefault(); void insertImages(files); return true;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });
  edRef.current = editor;

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: !!e?.isActive("bold"), italic: !!e?.isActive("italic"),
      h2: !!e?.isActive("heading", { level: 2 }), h3: !!e?.isActive("heading", { level: 3 }),
      ul: !!e?.isActive("bulletList"), ol: !!e?.isActive("orderedList"),
      quote: !!e?.isActive("blockquote"), link: !!e?.isActive("link"),
    }),
  });

  function setLink() {
    if (!editor) return;
    const prev = editor.getAttributes("link")["href"] as string | undefined;
    const raw = window.prompt("Link URL", prev ?? "https://");
    if (raw === null) return;
    const href = safeHref(raw);
    if (!href) { editor.chain().focus().extendMarkRange("link").unsetLink().run(); return; }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  }

  const c = () => editor!.chain().focus();
  const btns = [
    { label: "Bold", icon: Bold, on: s?.bold, run: () => c().toggleBold().run() },
    { label: "Italic", icon: Italic, on: s?.italic, run: () => c().toggleItalic().run() },
    { label: "Heading", icon: Heading2, on: s?.h2, run: () => c().toggleHeading({ level: 2 }).run() },
    { label: "Subheading", icon: Heading3, on: s?.h3, run: () => c().toggleHeading({ level: 3 }).run() },
    { label: "Bulleted list", icon: List, on: s?.ul, run: () => c().toggleBulletList().run() },
    { label: "Numbered list", icon: ListOrdered, on: s?.ol, run: () => c().toggleOrderedList().run() },
    { label: "Quote", icon: Quote, on: s?.quote, run: () => c().toggleBlockquote().run() },
    { label: "Add link", icon: Link2, on: s?.link, run: setLink },
    { label: "Remove link", icon: Unlink, on: false, run: () => c().unsetLink().run() },
    ...(onImage ? [{ label: "Add image", icon: ImagePlus, on: false, run: () => imgInput.current?.click() }] : []),
  ];

  return (
    <div className="rounded-md border bg-card focus-within:ring-2 focus-within:ring-ring">
      <div className="flex flex-wrap gap-0.5 border-b p-1">
        {btns.map((b) => (
          <button
            key={b.label} type="button" title={b.label} aria-label={b.label} aria-pressed={!!b.on}
            disabled={!editor} onMouseDown={(e) => e.preventDefault()} onClick={b.run}
            className={`rounded p-1.5 ${b.on ? "bg-accent text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
          >
            <b.icon className="h-4 w-4" />
          </button>
        ))}
      </div>
      <EditorContent editor={editor} />
      {onImage && <input ref={imgInput} type="file" accept="image/*" hidden aria-label="Choose image" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void insertImages(f); }} />}
    </div>
  );
}
