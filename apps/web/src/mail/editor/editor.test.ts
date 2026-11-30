// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

import { buildRichCalls } from "@/mail/editor/send"
import { htmlToText, isBlank, prepareHtml, replyQuote, sanitizeOutgoing, textToHtml } from "@/mail/editor/sanitize"
import { fillVars } from "@/mail/editor/templatesStore"

describe("htmlToText", () => {
  it("keeps paragraphs, lists, links and quotes readable", () => {
    const t = htmlToText('<p>Hello <b>Ana</b></p><ul><li>one</li><li>two</li></ul><ol><li>a</li></ol><p><a href="https://x.test">site</a></p><blockquote><p>q</p></blockquote>')
    expect(t).toBe("Hello Ana\n\n- one\n- two\n\n1. a\n\nsite (https://x.test)\n\n> q")
  })
})
describe("sanitize", () => {
  it("drops scripts and handlers", () => {
    const h = sanitizeOutgoing('<p onclick="x()">hi<script>alert(1)</script><a href="javascript:alert(1)">l</a></p>')
    expect(h).not.toMatch(/script|onclick|javascript:/)
  })
  it("turns uploaded images into cid parts and drops local blob images", () => {
    const { html, inline } = prepareHtml('<p><img src="blob:x" data-blob-id="B1" data-cid="c1" data-type="image/png" data-name="a.png"><img src="blob:y"></p>')
    expect(html).toContain('src="cid:c1"')
    expect(html).not.toContain("blob:")
    expect(inline).toEqual([{ blobId: "B1", cid: "c1", type: "image/png", name: "a.png" }])
  })
  it("detects blank bodies", () => { expect(isBlank("<p></p><p> </p>")).toBe(true); expect(isBlank("<p>x</p>")).toBe(false) })
  it("quotes without images", () => { expect(replyQuote("A", "now", '<p>hi<img src="https://t/p.gif"></p>', "").html).not.toContain("<img") })
  it("escapes plain text", () => { expect(textToHtml("a <b>\n\nc")).toBe("<p>a &lt;b&gt;</p><p>c</p>") })
})
describe("buildRichCalls", () => {
  it("sends text + html with inline and regular attachments", () => {
    const calls = buildRichCalls("a1", { identityId: "i", from: { email: "me@x.test" }, to: [{ email: "you@x.test" }], subject: "s", text: "plain", html: "<p>html</p>", draftsId: "d", sentId: "s",
      inline: [{ blobId: "B", cid: "c", type: "image/png", name: "n.png" }], attachments: [{ blobId: "F", name: "f.txt", type: "text/plain" }] })
    const draft = (calls[0]![1].create as Record<string, Record<string, unknown>>).draft!
    expect(draft.bodyValues).toEqual({ text: { value: "plain" }, html: { value: "<p>html</p>" } })
    expect(draft.htmlBody).toEqual([{ partId: "html", type: "text/html" }])
    expect(draft.attachments).toEqual([{ blobId: "F", type: "text/plain", name: "f.txt", disposition: "attachment" }, { blobId: "B", type: "image/png", name: "n.png", disposition: "inline", cid: "c" }])
  })
})
describe("template variables", () => {
  it("fills known variables and keeps unknown ones", () => {
    expect(fillVars("Hi {first_name} at {company}, {nope}", { first_name: "Ana", company: "Acme" })).toBe("Hi Ana at Acme, {nope}")
  })
})
