// Rich-text editor for compose, reply and forward (Tiptap). Flat 32px toolbar, ⌘B/I/U/K, templates on `;`,
// pasted or dropped images uploaded as blobs and sent as cid: inline parts, quoted history folded under "⋯".
import Image from "@tiptap/extension-image"
import Placeholder from "@tiptap/extension-placeholder"
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { Bold, FileText, ImagePlus, Italic, Link2, List, ListOrdered, Quote as QuoteIcon, RemoveFormatting, Strikethrough, Underline } from "lucide-react"
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { IconBtn } from "@/frame/bits"
import { isBlank, textToHtml, type Quote } from "@/mail/editor/sanitize"
import { fillVars } from "@/mail/editor/templatesStore"
import { TemplateManager, TemplatePicker } from "@/mail/editor/Templates"

export interface EditorImage { blobId: string; name: string; type: string }

/** Image with the extra attributes that tie it to its uploaded blob. */
const FllareImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      "data-blob-id": { default: null }, "data-cid": { default: null }, "data-type": { default: null }, "data-name": { default: null },
    }
  },
})

export interface RichEditorHandle {
  getHtml: () => string
  isBlank: () => boolean
  focus: (where?: "start" | "end") => void
  /** Add HTML after the existing content without moving the caret. */
  appendHtml: (html: string) => void
  editor: Editor | null
}

interface Props {
  initialHtml: string
  placeholder: string
  ariaLabel: string
  /** Class on the editable area (e2e hooks: sheet-body, reply-body). */
  contentClass?: string
  className?: string
  quote?: Quote | null
  /** Upload an image blob; resolves with the stored blob. */
  uploadImage: (f: File) => Promise<EditorImage>
  onUploading?: (n: number) => void
  onError?: (m: string) => void
  onChange?: () => void
  /** Variables for templates, read when one is inserted. */
  vars: () => Partial<Record<string, string>>
  /** Extra toolbar items (right side). */
  toolbarEnd?: ReactNode
  autoFocus?: boolean
  /** Signature editing: no images, no templates. */
  minimal?: boolean
}

const PROSE =
  "text-[14px] leading-[22px] text-foreground [&_.ProseMirror]:min-h-full [&_.ProseMirror]:outline-none [&_.ProseMirror_p]:my-0 [&_.ProseMirror_p+p]:mt-3 " +
  "[&_.ProseMirror_ul]:my-2 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:ps-6 [&_.ProseMirror_ol]:my-2 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:ps-6 " +
  "[&_.ProseMirror_blockquote]:my-2 [&_.ProseMirror_blockquote]:border-s-2 [&_.ProseMirror_blockquote]:border-border [&_.ProseMirror_blockquote]:ps-3 [&_.ProseMirror_blockquote]:text-ink-2 " +
  "[&_.ProseMirror_a]:text-brand [&_.ProseMirror_a]:underline [&_.ProseMirror_img]:my-2 [&_.ProseMirror_img]:max-h-72 [&_.ProseMirror_img]:max-w-full [&_.ProseMirror_img.ProseMirror-selectednode]:outline-2 [&_.ProseMirror_img.ProseMirror-selectednode]:outline-ring " +
  "[&_.ProseMirror_p.is-editor-empty:first-child]:before:pointer-events-none [&_.ProseMirror_p.is-editor-empty:first-child]:before:float-left [&_.ProseMirror_p.is-editor-empty:first-child]:before:h-0 [&_.ProseMirror_p.is-editor-empty:first-child]:before:text-muted-foreground [&_.ProseMirror_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]"

function Btn({ label, keys, active, onClick, children }: { label: string; keys?: string; active?: boolean; onClick: () => void; children: ReactNode }) {
  return <IconBtn label={label} keys={keys} active={active} onClick={onClick} aria-pressed={active}>{children}</IconBtn>
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const mod = isMac ? "⌘" : "Ctrl"

export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor(p, ref) {
  const [tplOpen, setTplOpen] = useState(false)
  const [manage, setManage] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState("")
  const [showQuote, setShowQuote] = useState(false)
  const pending = useRef(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const cb = useRef(p)
  cb.current = p
  const openLinkRef = useRef<() => void>(() => undefined)

  const insertImages = useCallback(async (editor: Editor, files: File[], pos?: number) => {
    for (const f of files) {
      pending.current++; cb.current.onUploading?.(pending.current)
      try {
        const up = await cb.current.uploadImage(f)
        const cid = `${Math.random().toString(36).slice(2, 10)}@fllare`
        const src = URL.createObjectURL(f)
        const chain = editor.chain().focus()
        if (pos !== undefined) chain.setTextSelection(pos)
        chain.setImage({ src, alt: f.name, "data-blob-id": up.blobId, "data-cid": cid, "data-type": up.type || f.type, "data-name": up.name || f.name } as never).run()
      } catch (e) {
        cb.current.onError?.(e instanceof Error ? e.message : `Couldn’t add ${f.name}.`)
      } finally { pending.current--; cb.current.onUploading?.(pending.current) }
    }
  }, [])

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: false, codeBlock: false, code: false, horizontalRule: false, link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } } }),
      Placeholder.configure({ placeholder: p.placeholder }),
      FllareImage.configure({ inline: false, allowBase64: false }),
    ],
    content: p.initialHtml,
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": p.ariaLabel, class: cn("min-h-24 px-4 py-3", p.contentClass) },
      handleKeyDown: (view, e) => {
        const m = isMac ? e.metaKey : e.ctrlKey
        // ⌘↵ sends (handled by the composer); don't let the editor turn it into a hard break over a selected image.
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") return true
        if (m && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); e.stopPropagation(); openLinkRef.current(); return true }
        if (e.key === ";" && !cb.current.minimal && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const { $from, empty } = view.state.selection
          if (empty && $from.parentOffset === 0 && $from.parent.type.name === "paragraph") { e.preventDefault(); setTplOpen(true); return true }
        }
        return false
      },
      handlePaste: (_view, e) => {
        if (cb.current.minimal) return false
        const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"))
        if (!imgs.length) return false
        e.preventDefault()
        void insertImages(editorRef.current!, imgs)
        return true
      },
      handleDrop: (view, e) => {
        if (cb.current.minimal) return false
        const imgs = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"))
        if (!imgs.length) return false
        e.preventDefault(); e.stopPropagation() // images become inline; other dropped files stay attachments (handled by the composer)
        const at = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos
        void insertImages(editorRef.current!, imgs, at)
        return true
      },
    },
    onUpdate: () => cb.current.onChange?.(),
  })
  const editorRef = useRef<Editor | null>(null)
  editorRef.current = editor

  useEffect(() => { if (editor && !editor.isDestroyed && p.autoFocus) editor.commands.focus("start") }, [editor]) // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    editor,
    getHtml: () => (editor && !editor.isDestroyed ? editor.getHTML() : ""),
    isBlank: () => isBlank(editor && !editor.isDestroyed ? editor.getHTML() : ""),
    focus: (where = "start") => { if (editor && !editor.isDestroyed) editor.commands.focus(where) },
    appendHtml: (html) => {
      if (!editor || editor.isDestroyed || !html) return
      const { from, to } = editor.state.selection
      editor.chain().insertContentAt(editor.state.doc.content.size, html, { updateSelection: false }).setTextSelection({ from: Math.min(from, editor.state.doc.content.size), to: Math.min(to, editor.state.doc.content.size) }).run()
    },
  }), [editor])

  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? ({
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
      bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), quote: e.isActive("blockquote"), link: e.isActive("link"),
    }) : null,
  })

  const openLink = () => {
    if (!editor) return
    setLinkUrl((editor.getAttributes("link").href as string | undefined) ?? "")
    setLinkOpen(true)
  }
  openLinkRef.current = openLink
  const applyLink = () => {
    if (!editor) return
    const url = linkUrl.trim()
    if (!url) editor.chain().focus().extendMarkRange("link").unsetLink().run()
    else {
      const href = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : /@/.test(url) && !/\s/.test(url) ? `mailto:${url}` : `https://${url}`
      if (/^javascript:/i.test(href)) return
      if (editor.state.selection.empty && !editor.isActive("link")) editor.chain().focus().insertContent(`<a href="${href.replace(/"/g, "&quot;")}">${url.replace(/</g, "&lt;")}</a> `).run()
      else editor.chain().focus().extendMarkRange("link").setLink({ href }).run()
    }
    setLinkOpen(false)
  }

  const insertTemplate = (body: string) => {
    if (!editor) return
    const html = textToHtml(fillVars(body, p.vars()))
    setTplOpen(false)
    // `;` was swallowed, so the caret sits on the empty line the template replaces.
    editor.chain().focus().insertContent(html).run()
  }

  const chain = () => editor!.chain().focus()

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", p.className)}>
      <div role="toolbar" aria-label="Formatting" onMouseDown={(e) => { if (e.currentTarget.contains(e.target as Node) && (e.target as HTMLElement).closest("button")) e.preventDefault() }} className="flex h-8 shrink-0 items-center gap-0.5 border-b bg-panel px-2">
        <Btn label="Bold" keys={`${mod} B`} active={st?.bold} onClick={() => chain().toggleBold().run()}><Bold /></Btn>
        <Btn label="Italic" keys={`${mod} I`} active={st?.italic} onClick={() => chain().toggleItalic().run()}><Italic /></Btn>
        <Btn label="Underline" keys={`${mod} U`} active={st?.underline} onClick={() => chain().toggleUnderline().run()}><Underline /></Btn>
        <Btn label="Strikethrough" active={st?.strike} onClick={() => chain().toggleStrike().run()}><Strikethrough /></Btn>
        <Separator orientation="vertical" className="mx-1 h-4" />
        <Btn label="Bulleted list" active={st?.bullet} onClick={() => chain().toggleBulletList().run()}><List /></Btn>
        <Btn label="Numbered list" active={st?.ordered} onClick={() => chain().toggleOrderedList().run()}><ListOrdered /></Btn>
        <Btn label="Quote" active={st?.quote} onClick={() => chain().toggleBlockquote().run()}><QuoteIcon /></Btn>
        <Popover open={linkOpen} onOpenChange={setLinkOpen}>
          <PopoverAnchor asChild><span className="inline-flex"><Btn label="Link" keys={`${mod} K`} active={st?.link} onClick={openLink}><Link2 /></Btn></span></PopoverAnchor>
          <PopoverContent align="start" className="w-72 gap-2 rounded-lg p-2" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).querySelector("input")?.focus() }}>
            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); applyLink() }}>
              <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="Paste or type a link" aria-label="Link address" className="h-8" />
              <Button type="submit" size="sm">Apply</Button>
            </form>
            {st?.link && <Button type="button" variant="ghost" size="sm" className="justify-start" onClick={() => { chain().extendMarkRange("link").unsetLink().run(); setLinkOpen(false) }}>Remove link</Button>}
          </PopoverContent>
        </Popover>
        {!p.minimal && <Btn label="Insert image" onClick={() => fileRef.current?.click()}><ImagePlus /></Btn>}
        <Btn label="Clear formatting" onClick={() => chain().clearNodes().unsetAllMarks().run()}><RemoveFormatting /></Btn>
        {!p.minimal && (<>
        <Separator orientation="vertical" className="mx-1 h-4" />
        <Popover open={tplOpen} onOpenChange={setTplOpen}>
          <PopoverAnchor asChild><span className="inline-flex"><Btn label="Templates" keys=";" onClick={() => setTplOpen((o) => !o)}><FileText /></Btn></span></PopoverAnchor>
          <PopoverContent align="start" className="w-80 gap-0 rounded-lg p-0" onCloseAutoFocus={(e) => { e.preventDefault(); editor?.commands.focus() }}>
            <TemplatePicker onPick={(t) => insertTemplate(t.body)} onManage={() => { setTplOpen(false); setManage(true) }} />
          </PopoverContent>
        </Popover>
        </>)}
        <span className="ms-auto flex items-center gap-0.5">{p.toolbarEnd}</span>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { if (editor) void insertImages(editor, Array.from(e.target.files ?? [])); e.target.value = "" }} />
      </div>
      <div className={cn("min-h-0 flex-1 overflow-y-auto", PROSE)} onClick={(e) => { if (e.target === e.currentTarget) editor?.commands.focus("end") }}>
        <EditorContent editor={editor} />
        {p.quote && (
          <div className="px-4 pb-3">
            <button type="button" aria-expanded={showQuote} aria-label={showQuote ? "Hide quoted text" : "Show quoted text"} onClick={() => setShowQuote((s) => !s)}
              className="inline-flex h-5 pointer-coarse:h-11 pointer-coarse:min-w-11 justify-center items-center rounded-[4px] bg-panel px-2 text-xs leading-none text-ink-2 hover:bg-panel-2">⋯</button>
            {showQuote && <div className="quoted-history mt-2 border-s-2 ps-3 text-[13px] leading-5 text-ink-2 [&_blockquote]:border-s-2 [&_blockquote]:ps-3 [&_p]:my-1.5" dangerouslySetInnerHTML={{ __html: p.quote.html }} />}
          </div>
        )}
      </div>
      <TemplateManager open={manage} onOpenChange={setManage} />
    </div>
  )
})
