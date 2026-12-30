/* oxlint-disable max-lines-per-function -- one table of CSS properties */
import camelToKebab from './camelToKebab'
import type { ITheme } from './types'

type Key = keyof ITheme

export type PropertyDescriptor =
  /** Written as given. `webkit` also writes the `-webkit-` name, which Safari needs. */
  | { kind: 'simple'; css: string; key: Key; webkit?: boolean }
  /** A length: a plain number gets a unit (rem, or px for line widths). */
  | { kind: 'convert'; css: string; key: Key; unit?: 'px' | undefined }
  | { kind: 'convert_fallback'; css: string; keys: Key[] }
  /** A whole or some of its sides: `css` is what it sets. The `narrower` keys win over it, wherever they stand. */
  | { kind: 'side'; css: readonly string[]; key: Key; unit?: 'rem' | 'px' | undefined; narrower: readonly Key[] }
  // `keys` lists what a special reads next to the key it is named after. A key
  // that is missing here is not found, and nothing is written for it.
  | { kind: 'special'; id: string; keys?: readonly Key[] }

// The keys are space-separated strings and the CSS names come from the keys:
// written out one by one, the list alone would be a fifth of the package.
const list = (keys: string): Key[] => keys.split(' ') as Key[]

const simple = (keys: string, webkit?: boolean): PropertyDescriptor[] =>
  list(keys).map((key) => {
    const d: PropertyDescriptor = { kind: 'simple', css: camelToKebab(key), key }
    if (webkit) d.webkit = true
    return d
  })

const convert = (keys: string, unit?: 'px'): PropertyDescriptor[] =>
  list(keys).map((key) => ({ kind: 'convert', css: camelToKebab(key), key, unit }))

const fallback = (key: string, size: string): PropertyDescriptor => ({
  kind: 'convert_fallback',
  css: camelToKebab(key),
  keys: [key, size] as Key[],
})

const special = (id: string, ...keys: Key[]): PropertyDescriptor => ({ kind: 'special', id, keys })

/**
 * The side stands where CSS puts it: `margin` + `top` → `marginTop`,
 * `borderWidth` + `top` → `borderTopWidth`. `x` and `y` take the same place.
 * The sides of `inset` have no prefix.
 */
const sideKey = (key: string, side: string): Key =>
  (key === 'inset' && side.length > 1
    ? side
    : key.replace(/^border|$/, `$&${side[0]!.toUpperCase()}${side.slice(1)}`)) as Key

/** The sides that a name sets, the wide names first. */
const EDGES = ['x left right', 'y top bottom', 'top', 'left', 'bottom', 'right']

const CORNERS = [
  'top topLeft topRight',
  'bottom bottomLeft bottomRight',
  'left topLeft bottomLeft',
  'right topRight bottomRight',
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
]

/** `padding`, `paddingX`, `paddingTop` …: every key writes its own declarations. */
const sides = (key: string, names: string[], unit?: 'rem' | 'px'): PropertyDescriptor[] => {
  const all = names.map((text) => {
    const [name, ...set] = text.split(' ') as [string, ...string[]]

    return { key: sideKey(key, name), set: set.length > 0 ? set : [name] }
  })

  return [
    { kind: 'side', css: [camelToKebab(key)], key: key as Key, unit, narrower: all.map((side) => side.key) },
    ...all.map(
      (side, i): PropertyDescriptor => ({
        kind: 'side',
        css: side.set.map((one) => camelToKebab(sideKey(key, one))),
        key: side.key,
        unit,
        narrower: all
          .slice(i + 1)
          .filter((other) => other.set.some((one) => side.set.includes(one)))
          .map((other) => other.key),
      }),
    ),
  ]
}

/**
 * Every CSS property with a theme key. The order here has no meaning: the
 * declarations are written in the order of the keys in the theme.
 *
 * A function, so that a bundle that never calls `styles()` drops the list.
 */
const buildPropertyMap = (): PropertyDescriptor[] => [
  ...simple('all'),
  special('fullScreen'),
  ...simple('display position boxSizing float'),

  // Inset
  ...sides('inset', EDGES, 'rem'),
  ...convert(
    'insetInline insetInlineStart insetInlineEnd insetBlock insetBlockStart insetBlockEnd',
  ),

  // Sizing
  fallback('width', 'size'),
  fallback('minWidth', 'minSize'),
  fallback('maxWidth', 'maxSize'),
  fallback('height', 'size'),
  fallback('minHeight', 'minSize'),
  fallback('maxHeight', 'maxSize'),
  ...convert('inlineSize blockSize minInlineSize minBlockSize maxInlineSize maxBlockSize'),
  ...simple('aspectRatio contain container containerType containerName'),
  ...convert(
    'containIntrinsicSize containIntrinsicWidth containIntrinsicHeight containIntrinsicInlineSize containIntrinsicBlockSize',
  ),
  ...simple('fieldSizing interpolateSize frameSizing zoom'),

  // Spacing
  ...sides('margin', EDGES, 'rem'),
  ...convert(
    'marginInline marginInlineStart marginInlineEnd marginBlock marginBlockStart marginBlockEnd',
  ),
  ...simple('marginTrim'),
  ...sides('padding', EDGES, 'rem'),
  ...convert(
    'paddingInline paddingInlineStart paddingInlineEnd paddingBlock paddingBlockStart paddingBlockEnd',
  ),

  // Flex and alignment
  ...convert('gridGap gap gridRowGap rowGap gridColumnGap columnGap'),
  ...simple(
    'placeItems placeContent placeSelf alignContent alignItems alignSelf justifyContent justifyItems justifySelf flex',
  ),
  ...convert('flexBasis'),
  ...simple(
    'flexFlow flexDirection flexWrap flexLineCount flexGrow flexShrink order readingFlow readingOrder',
  ),

  // Grid
  ...simple(
    'grid gridTemplate gridTemplateAreas gridTemplateColumns gridTemplateRows gridAutoFlow',
  ),
  ...convert('gridAutoColumns gridAutoRows'),
  ...simple('gridArea gridColumn gridColumnStart gridColumnEnd gridRow gridRowStart gridRowEnd'),

  // Font and text
  ...simple('font lineHeight fontFamily'),
  ...convert('fontSize'),
  ...simple(
    'fontSizeAdjust fontStretch fontWidth fontStyle fontWeight fontVariant fontVariantAlternates fontVariantCaps fontVariantEastAsian fontVariantEmoji fontVariantLigatures fontVariantNumeric fontVariantPosition fontKerning fontFeatureSettings fontLanguageOverride fontVariationSettings fontOpticalSizing fontPalette fontSynthesis fontSynthesisWeight fontSynthesisStyle fontSynthesisSmallCaps fontSynthesisPosition',
  ),
  ...simple(
    'textAlign textAlignLast textTransform textDecoration textDecorationColor textDecorationLine textDecorationStyle',
  ),
  ...convert('textDecorationThickness textUnderlineOffset'),
  ...simple(
    'textDecorationSkipInk textDecorationInset textUnderlinePosition textEmphasis textEmphasisColor textEmphasisStyle textEmphasisPosition',
  ),
  ...convert('letterSpacing wordSpacing textIndent'),
  ...simple(
    'textJustify textOverflow textShadow textRendering whiteSpace whiteSpaceCollapse textWrap textWrapMode textWrapStyle textBox textBoxTrim textBoxEdge textFit textSpacingTrim hangingPunctuation textAutospace textOrientation textCombineUpright lineBreak unicodeBidi verticalAlign baselineSource rubyAlign rubyOverhang rubyPosition mathDepth mathShift mathStyle wordBreak wordWrap overflowWrap writingMode direction hyphens hyphenateCharacter hyphenateLimitChars tabSize quotes',
  ),
  ...simple('boxDecorationBreak textSizeAdjust initialLetter', true),

  // Lists and counters
  ...simple(
    'listStyle listStyleImage listStylePosition listStyleType speakAs content counterIncrement counterReset counterSet',
  ),

  // Background and colours
  ...simple('color background backgroundColor'),
  special('backgroundImage'),
  ...simple('backgroundAttachment backgroundClip backgroundOrigin backgroundPosition'),
  ...convert('backgroundPositionX backgroundPositionY'),
  ...simple('backgroundRepeat backgroundSize backgroundBlendMode'),

  // Borders
  ...sides('borderRadius', CORNERS, 'rem'),
  ...convert(
    'borderStartStartRadius borderStartEndRadius borderEndStartRadius borderEndEndRadius borderBlockStartRadius borderBlockEndRadius borderInlineStartRadius borderInlineEndRadius',
  ),
  ...simple(
    'cornerShape cornerTopShape cornerRightShape cornerBottomShape cornerLeftShape cornerBlockStartShape cornerBlockEndShape cornerInlineStartShape cornerInlineEndShape cornerTopLeftShape cornerTopRightShape cornerBottomRightShape cornerBottomLeftShape cornerStartStartShape cornerStartEndShape cornerEndStartShape cornerEndEndShape',
  ),
  ...simple(
    'border borderTop borderBottom borderLeft borderRight borderInline borderBlock borderInlineStart borderInlineEnd borderBlockStart borderBlockEnd',
  ),
  ...sides('borderWidth', EDGES, 'px'),
  ...sides('borderStyle', EDGES),
  ...sides('borderColor', EDGES),
  ...convert(
    'borderInlineWidth borderInlineStartWidth borderInlineEndWidth borderBlockWidth borderBlockStartWidth borderBlockEndWidth',
    'px',
  ),
  ...simple(
    'borderInlineStyle borderInlineStartStyle borderInlineEndStyle borderBlockStyle borderBlockStartStyle borderBlockEndStyle borderInlineColor borderInlineStartColor borderInlineEndColor borderBlockColor borderBlockStartColor borderBlockEndColor',
  ),
  ...simple(
    'borderImage borderImageOutset borderImageRepeat borderImageSlice borderImageSource borderImageWidth borderShape borderCollapse',
  ),
  ...convert('borderSpacing'),
  ...simple('outline outlineColor outlineStyle'),
  ...convert('outlineWidth', 'px'),
  ...convert('outlineOffset'),

  // Effects
  ...simple(
    'opacity visibility boxShadow filter backdropFilter mixBlendMode isolation clip clipPath mask maskImage maskSize maskPosition maskRepeat maskOrigin maskClip maskComposite maskMode maskType maskBorder maskBorderOutset maskBorderRepeat maskBorderSlice maskBorderSource maskBorderWidth shapeOutside shapeImageThreshold',
  ),
  ...convert('shapeMargin'),
  ...simple(
    'objectFit objectPosition objectViewBox imageRendering imageOrientation dynamicRangeLimit',
  ),

  // Animation. `keyframe` is written into `animation`, before its value.
  special('animation', 'keyframe'),
  ...simple(
    'animationName animationDuration animationTimingFunction animationDelay animationIterationCount animationDirection animationFillMode animationPlayState animationComposition animationTimeline animationRange animationRangeStart animationRangeEnd scrollTimeline scrollTimelineName scrollTimelineAxis viewTimeline viewTimelineName viewTimelineAxis',
  ),
  ...convert('viewTimelineInset'),
  ...simple(
    'animationTrigger triggerScope timelineTrigger timelineTriggerName timelineTriggerSource timelineTriggerActivationRange timelineTriggerActivationRangeStart timelineTriggerActivationRangeEnd timelineTriggerActiveRange timelineTriggerActiveRangeStart timelineTriggerActiveRangeEnd timelineScope transition transitionDelay transitionDuration transitionProperty transitionTimingFunction transitionBehavior viewTransitionName viewTransitionClass viewTransitionScope',
  ),

  // Transform and motion path
  ...simple(
    'transform transformOrigin transformStyle transformBox translate rotate scale willChange backfaceVisibility perspectiveOrigin offset offsetPath',
  ),
  ...convert('perspective offsetDistance'),
  ...simple('offsetRotate offsetAnchor offsetPosition'),

  // Scrolling and overflow
  ...simple(
    'overflow overflowX overflowY overflowInline overflowBlock overflowAnchor scrollBehavior scrollSnapType scrollSnapAlign scrollSnapStop overscrollBehavior overscrollBehaviorX overscrollBehaviorY overscrollBehaviorInline overscrollBehaviorBlock scrollbarWidth scrollbarColor scrollbarGutter scrollAxisLock scrollInitialTarget scrollMarkerGroup scrollTargetGroup',
  ),
  ...convert('overflowClipMargin'),
  ...convert(
    'scrollMargin scrollMarginTop scrollMarginRight scrollMarginBottom scrollMarginLeft scrollMarginInline scrollMarginInlineStart scrollMarginInlineEnd scrollMarginBlock scrollMarginBlockStart scrollMarginBlockEnd scrollPadding scrollPaddingTop scrollPaddingRight scrollPaddingBottom scrollPaddingLeft scrollPaddingInline scrollPaddingInlineStart scrollPaddingInlineEnd scrollPaddingBlock scrollPaddingBlockStart scrollPaddingBlockEnd',
  ),

  // Interaction
  ...simple('userSelect', true),
  ...simple(
    'cursor pointerEvents touchAction resize appearance caretColor caretShape caretAnimation accentColor colorScheme forcedColorAdjust interactivity interestDelay interestDelayStart interestDelayEnd linkParameters windowDrag',
  ),

  // Tables, columns and pages
  ...simple('captionSide emptyCells tableLayout columns columnCount columnWrap'),
  ...convert('columnWidth columnHeight'),
  ...simple('columnRule columnRuleStyle columnRuleColor columnFill columnSpan'),
  ...convert('columnRuleWidth', 'px'),
  ...simple('breakBefore breakAfter breakInside pageBreakBefore pageBreakAfter pageBreakInside orphans widows printColorAdjust page'),
  ...simple('clear contentVisibility zIndex'),

  // Anchor positioning
  ...simple(
    'anchorName anchorScope positionAnchor positionArea positionTry positionTryOrder positionTryFallbacks positionVisibility',
  ),

  // SVG. A plain number is valid for a stroke, not for the geometry.
  ...simple(
    'fill fillOpacity fillRule stroke strokeColor strokeWidth strokeOpacity strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin strokeMiterlimit paintOrder vectorEffect clipRule shapeRendering stopColor stopOpacity floodColor floodOpacity lightingColor colorInterpolation colorRendering colorInterpolationFilters marker markerStart markerMid markerEnd textAnchor dominantBaseline alignmentBaseline d',
  ),
  ...convert('baselineShift x y r cx cy rx ry'),

  special('hideEmpty'),
  special('clearFix'),
  special('extendCss'),
]

const propertyMap = /* @__PURE__ */ buildPropertyMap()

export default propertyMap
