/** A same-site file no page serves (feeds, txt). */
export const isFileHref = (href: string): boolean => /\.(xml|txt|json|svg|png|pdf)$/i.test(href)
