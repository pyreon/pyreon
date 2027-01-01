/**
 * What `renderToString` emits for the components of `svg-shared-root.fixture.tsx`
 * given `SSR_PROPS`: the server markup the browser test hydrates over.
 * Locked by `tpl-svg-shared-root-ssr.test.tsx`, which renders them.
 */
export const SSR_PROPS = { rows: (): string[] => ['a', 'b'], on: (): boolean => true, t: 'node' }

export const SSR: Record<string, string> = {
  Dot: "<svg data-testid=\"dot\"><circle cx=\"5\" cy=\"5\" r=\"4\"><title data-testid=\"tip\">hello</title></circle></svg>",
  GTitle: "<svg><g data-g=\"1\"><title data-testid=\"g-title\">node</title></g></svg>",
  LinkBoth: "<div><svg><a href=\"#l\" data-testid=\"l-svg\">s</a></svg><p><a href=\"#l\" data-testid=\"l-html\">h</a></p></div>",
  TextLinkBoth: "<div><svg><a href=\"#t\" data-testid=\"tl-svg\"><text>t</text></a></svg><a href=\"#t\" data-testid=\"tl-html\"><text>t</text></a></div>",
  HtmlContentLink: "<a href=\"#h\" data-testid=\"html-content-link\"><span>s</span></a>",
  IconButton: "<button><svg viewBox=\"0 0 1 1\"><title data-testid=\"ib-title\">Close</title><path d=\"M0 0\"></path></svg></button>",
  IconLink: "<div><svg viewBox=\"0 0 1 1\"><a href=\"#i\" data-testid=\"il-a\"><text>t</text></a></svg></div>",
  GroupLink: "<svg><g><a href=\"#g\" data-testid=\"group-a\"><text>link</text></a></g></svg>",
  ShowLink: "<svg><!--$--><a href=\"#s\" data-testid=\"show-a\"><text>link</text></a><!--/$--></svg>",
  FOLink: "<svg><foreignObject width=\"10\" height=\"10\"><a href=\"#f\" data-testid=\"fo-a\">x</a></foreignObject></svg>",
  Rows: "<div><svg><!--pyreon-for--><a href=\"#r\" data-testid=\"row-svg\">a</a><a href=\"#r\" data-testid=\"row-svg\">b</a><!--/pyreon-for:a b--></svg><ul><!--pyreon-for--><a href=\"#r\" data-testid=\"row-html\">a</a><a href=\"#r\" data-testid=\"row-html\">b</a><!--/pyreon-for:a b--></ul></div>",
  PlainRows: "<div><svg><!--pyreon-for--><g data-testid=\"prow-svg\">a</g><g data-testid=\"prow-svg\">b</g><!--/pyreon-for:a b--></svg><ul><!--pyreon-for--><li data-testid=\"prow-html\">a</li><li data-testid=\"prow-html\">b</li><!--/pyreon-for:a b--></ul></div>",
  Shows: "<div><svg><!--$--><title data-testid=\"show-svg\">t</title><!--/$--></svg><p><!--$--><a href=\"#s\" data-testid=\"show-html\">x</a><!--/$--></p></div>",
  KeyedRows: "<svg><!--$--><!--pyreon-for--><a href=\"#k\" data-testid=\"krow\">a</a><a href=\"#k\" data-testid=\"krow\">b</a><!--/pyreon-for:a b--><!--/$--><g><!--$--><!--pyreon-for--><a href=\"#k\" data-testid=\"krow-group\">a</a><a href=\"#k\" data-testid=\"krow-group\">b</a><!--/pyreon-for:a b--><!--/$--></g></svg>",
  TitleProp: "<svg><!--$--><title data-testid=\"tp-title\">node</title><!--/$--></svg>",
  HoleLink: "<div><a href=\"#o\" data-testid=\"hole-link\">x</a></div>",
}
