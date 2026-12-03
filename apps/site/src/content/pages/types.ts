// The shape of a content page (product, solution, security topic). Pages are data; one template renders them
// (src/components/page/ContentPage.astro), so every page shares the same typographic rhythm.
//
// Writing rules: every statement is true of the product today, or sits in a block marked `coming: true`.
// Use {{brand}} for the product name. Inline markup in strings: **bold**, `code`, [label](/href).

/** A real product screenshot from src/assets/product (name without -light/-dark), optionally cropped. */
export interface ShotRef {
  shot: string
  alt: string
  /** Crop in percent of the image: [top, right, bottom, left] insets, e.g. [0, 0, 40, 0] keeps the top 60%. */
  crop?: [number, number, number, number]
  caption?: string
}

/** A diagram built in HTML by a component in src/components/diagrams (by key). */
export interface DiagramRef { diagram: "domain" | "import" | "platform" | "migration" | "identity" | "dns-flow" | "export"; caption?: string }

export type Visual = ShotRef | DiagramRef

export interface Fact { value: string; label: string }

export interface Section {
  id: string
  eyebrow: string
  title: string
  /** One or two short paragraphs. */
  body: string[]
  bullets?: string[]
  visual?: Visual
  /** Put the visual on the left. */
  flip?: boolean
  /** Paint the section in the always-dark style. */
  dark?: boolean
  coming?: boolean
}

export interface GridItem { icon: string; title: string; text: string; coming?: boolean }
export interface Step { title: string; text: string }
export interface QA { q: string; a: string }
export interface Related { label: string; href: string; text: string }

export interface ContentPageData {
  path: string
  /** Breadcrumb trail label and the nav group it sits in. */
  crumb: { group: string; label: string }
  meta: { title: string; description: string; og?: string }
  hero: {
    eyebrow: string
    title: string
    lede: string
    /** Either a product screenshot, a diagram, or nothing (type-only hero). */
    visual?: Visual
    cta?: { label: string; href: string }[]
    coming?: boolean
  }
  /** 3–4 true, specific facts about the product (no customer numbers). */
  facts?: Fact[]
  sections: Section[]
  steps?: { eyebrow: string; title: string; items: Step[] }
  grid?: { eyebrow: string; title: string; items: GridItem[] }
  faq?: QA[]
  related?: Related[]
  /** Closing band. */
  close?: { title: string; text: string; cta: { label: string; href: string } }
}
