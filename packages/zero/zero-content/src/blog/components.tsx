import { cx, nativeCompat, Show } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { Link } from '@pyreon/router'
import { Present } from '../_shared/Present'
import { trimEndChars } from '../_shared/trim-chars'
import { formatPostDate, isoDay } from './posts'
import type { BlogAuthor, BlogCover, BlogPost, BlogTag, BlogTagCount } from './posts'

// ─── Blog components ──────────────────────────────────────────────────────
//
// Plain, data-in components. Every class is `pyreon-blog-…`; the optional
// stylesheet `@pyreon/zero-content/blog.css` styles them with zero
// specificity and CSS variables that fall back to the host's colours, so a
// site restyles them with ordinary rules — or replaces any of them, since
// the routes only compose these from the queries.
//
// They follow their props like any component. A list is a plain `.map()` that
// is drawn again when it changes: in a `<For>` a post with the same slug and a
// new title would keep its old card. Conditional parts use `<Show>` with an
// accessor child so an absent value is never dereferenced, and the sign-up form
// uses `<Present>`, which keeps a typed address when a text around it changes.

/** Intrinsic size of cover images — sets `width`/`height` to avoid layout shift. */
export interface CoverSize {
  width: number
  height: number
}

export interface CoverImageProps {
  cover: BlogCover
  class: string
  size?: CoverSize | undefined
  /** `'lazy'` for cards below the fold; the post cover loads eagerly. */
  loading?: 'lazy' | 'eager' | undefined
}

/**
 * A post's cover `<img>`. A plain image, not zero's `<Image>`: covers are
 * arbitrary URLs (a file in `public/` or an absolute URL) whose size the
 * blog only knows when `coverSize` is configured, and `<Image>` needs a
 * `?optimize` import or both dimensions. (Exempted from
 * `pyreon/prefer-zero-image` in .pyreonlintrc.json for this reason.)
 */
export const CoverImage = /* @__PURE__ */ nativeCompat(function CoverImage(props: CoverImageProps): VNodeChild {
  return (
    <img
      class={props.class}
      src={props.cover.src}
      alt={props.cover.alt}
      width={props.size?.width}
      height={props.size?.height}
      loading={props.loading ?? 'lazy'}
      decoding="async"
    />
  )
})

export interface PostDateProps {
  date: Date
  locale?: string | undefined
}

/** `<time>` with the machine-readable day and a localised label. */
export const PostDate = /* @__PURE__ */ nativeCompat(function PostDate(props: PostDateProps): VNodeChild {
  return <time datetime={isoDay(props.date)}>{formatPostDate(props.date, props.locale)}</time>
})

export interface TagListProps {
  tags: readonly (BlogTag | BlogTagCount)[]
  /** Accessible name of the list. Default `Tags`. */
  label?: string | undefined
  class?: string | undefined
}

/** Links to tag pages, with post counts when the tags carry them. */
export const TagList = /* @__PURE__ */ nativeCompat(function TagList(props: TagListProps): VNodeChild {
  return (
    <Show when={props.tags.length > 0}>
      {() => (
        <ul class={props.class ?? 'pyreon-blog-tags'} aria-label={props.label ?? 'Tags'}>
          {props.tags.map((tag) => (
            <li class="pyreon-blog-tags__item">
              <Link to={tag.url} class="pyreon-blog-tag" rel="tag">
                <span class="pyreon-blog-tag__name">#{tag.name}</span>
                <Show when={'count' in tag}>
                  {() => <span class="pyreon-blog-tag__count">{(tag as BlogTagCount).count}</span>}
                </Show>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Show>
  )
})

export interface BylineProps {
  authors: readonly BlogAuthor[]
}

/** "Ada Lovelace and Grace Hopper", each linked when the author has a URL. */
export const Byline = /* @__PURE__ */ nativeCompat(function Byline(props: BylineProps): VNodeChild {
  return (
    <span class="pyreon-blog-byline">
      {props.authors.map((author) => (
        <span class="pyreon-blog-byline__author">
          <Show when={author.url !== undefined} fallback={author.name}>
            {() => (
              <Link to={author.url ?? '/'} rel="author">
                {author.name}
              </Link>
            )}
          </Show>
        </span>
      ))}
    </span>
  )
})

export interface PostMetaProps {
  post: BlogPost
  locale?: string | undefined
  /** Show the byline. Default `true`. */
  byline?: boolean | undefined
}

/** Date, byline and reading time of a post, in one line. */
export const PostMeta = /* @__PURE__ */ nativeCompat(function PostMeta(props: PostMetaProps): VNodeChild {
  return (
    <p class="pyreon-blog-meta">
      <Show when={props.byline !== false && props.post.authors.length > 0}>
        {() => <Byline authors={props.post.authors} />}
      </Show>
      <span class="pyreon-blog-meta__date">
        <PostDate date={props.post.date} locale={props.locale} />
      </span>
      <Show when={props.post.updated !== undefined}>
        {() => (
          <span class="pyreon-blog-meta__updated">
            Updated <PostDate date={props.post.updated as Date} locale={props.locale} />
          </span>
        )}
      </Show>
      <span class="pyreon-blog-meta__reading">{props.post.readingMinutes} min read</span>
    </p>
  )
})

export interface PostCardProps {
  post: BlogPost
  locale?: string | undefined
  coverSize?: CoverSize | undefined
}

/** One post in a listing: cover, date, title, description, tags. */
export const PostCard = /* @__PURE__ */ nativeCompat(function PostCard(props: PostCardProps): VNodeChild {
  return (
    <article class="pyreon-blog-card">
      <Link to={props.post.url} class="pyreon-blog-card__link">
        <Show when={props.post.cover !== undefined}>
          {() => (
            <CoverImage
              cover={props.post.cover as BlogCover}
              class="pyreon-blog-card__cover"
              size={props.coverSize}
            />
          )}
        </Show>
        <div class="pyreon-blog-card__text">
          <PostMeta post={props.post} locale={props.locale} byline={false} />
          <h2 class="pyreon-blog-card__title">{props.post.title}</h2>
          <p class="pyreon-blog-card__description">{props.post.description}</p>
        </div>
      </Link>
      <TagList tags={props.post.tags} class="pyreon-blog-tags pyreon-blog-card__tags" />
    </article>
  )
})

export interface PostListProps {
  posts: readonly BlogPost[]
  locale?: string | undefined
  coverSize?: CoverSize | undefined
  /** Shown when there are no posts. Default `No posts yet.` */
  empty?: VNodeChild
}

/** A list of post cards, newest first as given. */
export const PostList = /* @__PURE__ */ nativeCompat(function PostList(props: PostListProps): VNodeChild {
  return (
    <Show
      when={props.posts.length > 0}
      fallback={<p class="pyreon-blog-empty">{props.empty ?? 'No posts yet.'}</p>}
    >
      {() => (
        <ol class="pyreon-blog-list">
          {props.posts.map((post) => (
            <li class="pyreon-blog-list__item">
              <PostCard post={post} locale={props.locale} coverSize={props.coverSize} />
            </li>
          ))}
        </ol>
      )}
    </Show>
  )
})

export interface PostHeaderProps {
  post: BlogPost
  locale?: string | undefined
  /** Back link above the title, e.g. `{ href: '/blog', label: 'All posts' }`. */
  back?: { href: string; label: string } | undefined
  /** Only shown while previewing an unpublished post in dev. */
  status?: 'draft' | 'scheduled' | undefined
}

/** Title, byline, date, reading time and tags of a post. */
export const PostHeader = /* @__PURE__ */ nativeCompat(function PostHeader(props: PostHeaderProps): VNodeChild {
  return (
    <header class="pyreon-blog-post__header">
      <Show when={props.back !== undefined}>
        {() => (
          <Link to={props.back?.href ?? '/'} class="pyreon-blog-post__back">
            ← {props.back?.label}
          </Link>
        )}
      </Show>
      <Show when={props.status !== undefined}>
        {() => (
          <p class="pyreon-blog-status" role="note">
            {props.status === 'draft'
              ? 'Draft: not published. Only visible in development.'
              : 'Scheduled: dated in the future. Only visible in development.'}
          </p>
        )}
      </Show>
      <h1 class="pyreon-blog-post__title">{props.post.title}</h1>
      <PostMeta post={props.post} locale={props.locale} />
      <TagList tags={props.post.tags} />
    </header>
  )
})

export interface PaginationProps {
  page: number
  pageCount: number
  /** Site path of page `n` (page 1 is usually the blog index). */
  href: (page: number) => string
}

/** "← Newer posts · Page 2 of 5 · Older posts →". Renders nothing for one page. */
export const Pagination = /* @__PURE__ */ nativeCompat(function Pagination(props: PaginationProps): VNodeChild {
  return (
    <Show when={props.pageCount > 1}>
      {() => (
        <nav class="pyreon-blog-pagination" aria-label="Pagination">
          <Show when={props.page > 1}>
            {() => (
              <Link to={props.href(props.page - 1)} class="pyreon-blog-pagination__newer" rel="prev">
                ← Newer posts
              </Link>
            )}
          </Show>
          <span class="pyreon-blog-pagination__status" aria-current="page">
            Page {props.page} of {props.pageCount}
          </span>
          <Show when={props.page < props.pageCount}>
            {() => (
              <Link to={props.href(props.page + 1)} class="pyreon-blog-pagination__older" rel="next">
                Older posts →
              </Link>
            )}
          </Show>
        </nav>
      )}
    </Show>
  )
})

export interface PostNavProps {
  /** The next older post. */
  previous?: BlogPost | undefined
  /** The next newer post. */
  next?: BlogPost | undefined
}

/** Links to the previous (older) and next (newer) posts. */
export const PostNav = /* @__PURE__ */ nativeCompat(function PostNav(props: PostNavProps): VNodeChild {
  return (
    <Show when={props.previous !== undefined || props.next !== undefined}>
      {() => (
        <nav class="pyreon-blog-postnav" aria-label="More posts">
          <Show when={props.previous !== undefined}>
            {() => (
              <Link
                to={(props.previous as BlogPost).url}
                class="pyreon-blog-postnav__link pyreon-blog-postnav__link--previous"
                rel="prev"
              >
                <span class="pyreon-blog-postnav__label">← Previous post</span>
                <span class="pyreon-blog-postnav__title">{(props.previous as BlogPost).title}</span>
              </Link>
            )}
          </Show>
          <Show when={props.next !== undefined}>
            {() => (
              <Link
                to={(props.next as BlogPost).url}
                class="pyreon-blog-postnav__link pyreon-blog-postnav__link--next"
                rel="next"
              >
                <span class="pyreon-blog-postnav__label">Next post →</span>
                <span class="pyreon-blog-postnav__title">{(props.next as BlogPost).title}</span>
              </Link>
            )}
          </Show>
        </nav>
      )}
    </Show>
  )
})

export interface RelatedPostsProps {
  posts: readonly BlogPost[]
  locale?: string | undefined
  /** Heading above the list. Default `Related posts`. */
  heading?: string | undefined
}

/** A short list of related posts. Renders nothing when there are none. */
export const RelatedPosts = /* @__PURE__ */ nativeCompat(function RelatedPosts(props: RelatedPostsProps): VNodeChild {
  return (
    <Show when={props.posts.length > 0}>
      {() => (
        <section class="pyreon-blog-related" aria-label={props.heading ?? 'Related posts'}>
          <h2 class="pyreon-blog-related__heading">{props.heading ?? 'Related posts'}</h2>
          <ul class="pyreon-blog-related__list">
            {props.posts.map((post) => (
              <li class="pyreon-blog-related__item">
                <Link to={post.url} class="pyreon-blog-related__link">
                  {post.title}
                </Link>
                <span class="pyreon-blog-related__date">
                  <PostDate date={post.date} locale={props.locale} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Show>
  )
})

/** One share target: a label and a plain URL the browser opens. */
export interface ShareTarget {
  network: 'x' | 'bluesky' | 'linkedin' | 'mastodon'
  label: string
  href: string
}

/**
 * Plain share-intent URLs for X, Bluesky, LinkedIn and Mastodon — no
 * scripts, no tracking parameters. Mastodon has no central host, so its
 * link opens the share form of `mastodonInstance` (default
 * `mastodon.social`); readers on another server change the host.
 */
export function shareTargets(url: string, title: string, mastodonInstance = 'mastodon.social'): ShareTarget[] {
  const text = encodeURIComponent(title)
  const link = encodeURIComponent(url)
  const both = encodeURIComponent(`${title} ${url}`)
  const host = trimEndChars(mastodonInstance.replace(/^https?:\/\//, ''), '/')
  return [
    { network: 'x', label: 'X', href: `https://x.com/intent/post?text=${text}&url=${link}` },
    { network: 'bluesky', label: 'Bluesky', href: `https://bsky.app/intent/compose?text=${both}` },
    {
      network: 'linkedin',
      label: 'LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${link}`,
    },
    { network: 'mastodon', label: 'Mastodon', href: `https://${host}/share?text=${both}` },
  ]
}

export interface ShareLinksProps {
  /** Absolute URL of the post. */
  url: string
  title: string
  mastodonInstance?: string | undefined
  /** Text before the links. Default `Share:`. */
  label?: string | undefined
}

/** Share links built as plain intent URLs (no third-party scripts). */
export const ShareLinks = /* @__PURE__ */ nativeCompat(function ShareLinks(props: ShareLinksProps): VNodeChild {
  const targets = shareTargets(props.url, props.title, props.mastodonInstance)
  return (
    <p class="pyreon-blog-share">
      <span class="pyreon-blog-share__label">{props.label ?? 'Share:'}</span>
      {targets.map((target) => (
        <a
          class={cx(['pyreon-blog-share__link', `pyreon-blog-share__link--${target.network}`])}
          href={target.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {target.label}
        </a>
      ))}
    </p>
  )
})

export interface NewsletterFormProps {
  /**
   * The provider's form endpoint. While it is unset (or empty) the form
   * renders NOTHING, so a site can ship the component before the account
   * exists.
   */
  action?: string | undefined
  /** Name of the email input the provider expects. Default `email`. */
  emailName?: string | undefined
  /** Extra hidden fields the provider requires (list id, tags…). */
  hidden?: Readonly<Record<string, string>> | undefined
  heading?: string | undefined
  description?: string | undefined
  /** Button text. Default `Subscribe`. */
  submitLabel?: string | undefined
}

/**
 * A plain HTML sign-up form that posts to `action` — no script, no
 * third-party embed. Works without JavaScript.
 */
export const NewsletterForm = /* @__PURE__ */ nativeCompat(function NewsletterForm(props: NewsletterFormProps): VNodeChild {
  const hidden = Object.entries(props.hidden ?? {})
  return (
    <Present when={typeof props.action === 'string' && props.action.length > 0}>
      {() => (
        <form class="pyreon-blog-newsletter" action={props.action} method="post">
          <Show when={props.heading !== undefined}>
            {() => <p class="pyreon-blog-newsletter__heading">{props.heading}</p>}
          </Show>
          <Show when={props.description !== undefined}>
            {() => <p class="pyreon-blog-newsletter__description">{props.description}</p>}
          </Show>
          {hidden.map((field) => <input type="hidden" name={field[0]} value={field[1]} />)}
          <span class="pyreon-blog-newsletter__row">
            <input
              class="pyreon-blog-newsletter__email"
              type="email"
              name={props.emailName ?? 'email'}
              required
              autoComplete="email"
              placeholder="you@example.com"
              aria-label="Email address"
            />
            <button class="pyreon-blog-newsletter__submit" type="submit">
              {props.submitLabel ?? 'Subscribe'}
            </button>
          </span>
        </form>
      )}
    </Present>
  )
})

export interface CallToActionLink {
  label: string
  /** An in-app path (client-side navigation) or an absolute URL. For the feed, use `PostEnd`'s `feedPath`. */
  href: string
}

export interface CallToActionProps {
  heading: string
  text?: string | undefined
  /** A shell command shown in a code block, e.g. `npm create @pyreon/zero@latest`. */
  command?: string | undefined
  links?: readonly CallToActionLink[] | undefined
}

/** A call-to-action box: heading, a line of text, an optional command and links. */
export const CallToAction = /* @__PURE__ */ nativeCompat(function CallToAction(props: CallToActionProps): VNodeChild {
  return (
    <section class="pyreon-blog-cta" aria-label={props.heading}>
      <p class="pyreon-blog-cta__heading">{props.heading}</p>
      <Show when={props.text !== undefined}>{() => <p class="pyreon-blog-cta__text">{props.text}</p>}</Show>
      <Show when={props.command !== undefined}>
        {() => (
          <pre class="pyreon-blog-cta__command">
            <code>{props.command}</code>
          </pre>
        )}
      </Show>
      <Show when={(props.links ?? []).length > 0}>
        {() => (
          <p class="pyreon-blog-cta__links">
            {(props.links ?? []).map((link) => (
              <Link to={link.href} class="pyreon-blog-cta__link">
                {link.label}
              </Link>
            ))}
          </p>
        )}
      </Show>
    </section>
  )
})

export interface PostEndProps {
  /** Absolute URL of the post (share links). */
  url: string
  title: string
  /** The call-to-action box; omitted or `false` renders none. */
  cta?: CallToActionProps | false | undefined
  /** Share links. Default `true`. */
  share?: boolean | { mastodonInstance?: string | undefined } | undefined
  /** Site path of the RSS feed; a "Follow via RSS" link when set. */
  feedPath?: string | undefined
  /** A newsletter sign-up form (renders nothing while its `action` is empty). */
  newsletter?: NewsletterFormProps | false | undefined
}

/**
 * The end of a post: an optional call to action, share links, a feed link
 * and a newsletter form — each one on or off. A site whose posts carry
 * their own closing turns `cta` off and keeps the rest.
 */
export const PostEnd = /* @__PURE__ */ nativeCompat(function PostEnd(props: PostEndProps): VNodeChild {
  const share = props.share ?? true

  const letter = (): NewsletterFormProps | undefined => props.newsletter || undefined

  return (
    <div class="pyreon-blog-end">
      <Show when={props.cta !== undefined && props.cta !== false}>
        {() => <CallToAction {...(props.cta as CallToActionProps)} />}
      </Show>
      <Show when={share !== false}>
        {() => (
          <ShareLinks
            url={props.url}
            title={props.title}
            mastodonInstance={typeof share === 'object' ? share.mastodonInstance : undefined}
          />
        )}
      </Show>
      <Show when={props.feedPath !== undefined}>
        {() => (
          <p class="pyreon-blog-end__feed">
            <a href={props.feedPath} rel="alternate" type="application/rss+xml">
              Follow the blog via RSS
            </a>
          </p>
        )}
      </Show>
      <Present when={letter() !== undefined}>
        {() => (
          <NewsletterForm
            action={letter()?.action}
            emailName={letter()?.emailName}
            hidden={letter()?.hidden}
            heading={letter()?.heading}
            description={letter()?.description}
            submitLabel={letter()?.submitLabel}
          />
        )}
      </Present>
    </div>
  )
})
