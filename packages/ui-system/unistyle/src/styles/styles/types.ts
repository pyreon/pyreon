type PropertyValue = string | number | null | undefined
type Color = string | null | undefined
type NumberOrText = string | number

/**
 * Names that look like a style key: nothing is written for them. As `never` they
 * are a type error, also where a theme may hold keys of its own.
 */
interface NoKeys {
  /** @deprecated Write `borderTopRadius`. */
  borderRadiusTop?: never
  /** @deprecated Write `borderBottomRadius`. */
  borderRadiusBottom?: never
  /** @deprecated Write `borderLeftRadius`. */
  borderRadiusLeft?: never
  /** @deprecated Write `borderRightRadius`. */
  borderRadiusRight?: never
  /** @deprecated Write `borderTopLeftRadius`. */
  borderRadiusTopLeft?: never
  /** @deprecated Write `borderTopRightRadius`. */
  borderRadiusTopRight?: never
  /** @deprecated Write `borderBottomLeftRadius`. */
  borderRadiusBottomLeft?: never
  /** @deprecated Write `borderBottomRightRadius`. */
  borderRadiusBottomRight?: never
  /** @deprecated Write `borderXWidth`. */
  borderWidthX?: never
  /** @deprecated Write `borderYWidth`. */
  borderWidthY?: never
  /** @deprecated Write `borderTopWidth`. */
  borderWidthTop?: never
  /** @deprecated Write `borderLeftWidth`. */
  borderWidthLeft?: never
  /** @deprecated Write `borderBottomWidth`. */
  borderWidthBottom?: never
  /** @deprecated Write `borderRightWidth`. */
  borderWidthRight?: never
  /** @deprecated Write `borderXStyle`. */
  borderStyleX?: never
  /** @deprecated Write `borderYStyle`. */
  borderStyleY?: never
  /** @deprecated Write `borderTopStyle`. */
  borderStyleTop?: never
  /** @deprecated Write `borderLeftStyle`. */
  borderStyleLeft?: never
  /** @deprecated Write `borderBottomStyle`. */
  borderStyleBottom?: never
  /** @deprecated Write `borderRightStyle`. */
  borderStyleRight?: never
  /** @deprecated Write `borderXColor`. */
  borderColorX?: never
  /** @deprecated Write `borderYColor`. */
  borderColorY?: never
  /** @deprecated Write `borderTopColor`. */
  borderColorTop?: never
  /** @deprecated Write `borderLeftColor`. */
  borderColorLeft?: never
  /** @deprecated Write `borderBottomColor`. */
  borderColorBottom?: never
  /** @deprecated Write `borderRightColor`. */
  borderColorRight?: never
  /** @deprecated No browser has it. Write `'-webkit-line-clamp'`. */
  lineClamp?: never
  /** @deprecated No browser has it. Write `'-webkit-box-orient'`. */
  boxOrient?: never
  /** @deprecated No browser has it. Write `'-webkit-font-smoothing'`. */
  fontSmooth?: never
  /** @deprecated Write the CSS name: `'-webkit-line-clamp'`. */
  [name: `Webkit${string}`]: never
  /** @deprecated Write the CSS name: `'-moz-osx-font-smoothing'`. */
  [name: `Moz${string}`]: never
}

export interface ITheme extends NoKeys {
  // Special
  fullScreen?: boolean
  hideEmpty?: boolean
  clearFix?: boolean
  extendCss?: string | ((css: (...args: any[]) => string) => string)

  // Position
  all?: string
  display?: string
  position?: string
  boxSizing?: string
  boxDecorationBreak?: string
  float?: string

  // Inset
  inset?: PropertyValue
  insetX?: PropertyValue
  insetY?: PropertyValue
  top?: PropertyValue
  left?: PropertyValue
  bottom?: PropertyValue
  right?: PropertyValue

  // Sizing
  width?: PropertyValue
  minWidth?: PropertyValue
  maxWidth?: PropertyValue
  height?: PropertyValue
  minHeight?: PropertyValue
  maxHeight?: PropertyValue
  size?: PropertyValue
  minSize?: PropertyValue
  maxSize?: PropertyValue
  gap?: PropertyValue
  aspectRatio?: NumberOrText
  frameSizing?: string
  contain?: string
  containerType?: string
  containerName?: string
  container?: string
  containIntrinsicSize?: PropertyValue
  containIntrinsicWidth?: PropertyValue
  containIntrinsicHeight?: PropertyValue
  containIntrinsicBlockSize?: PropertyValue
  containIntrinsicInlineSize?: PropertyValue
  fieldSizing?: string
  interpolateSize?: string
  zoom?: NumberOrText
  inlineSize?: PropertyValue
  blockSize?: PropertyValue
  minInlineSize?: PropertyValue
  minBlockSize?: PropertyValue
  maxInlineSize?: PropertyValue
  maxBlockSize?: PropertyValue

  // Spacing
  margin?: PropertyValue
  marginX?: PropertyValue
  marginY?: PropertyValue
  marginTop?: PropertyValue
  marginLeft?: PropertyValue
  marginBottom?: PropertyValue
  marginRight?: PropertyValue
  padding?: PropertyValue
  paddingX?: PropertyValue
  paddingY?: PropertyValue
  paddingTop?: PropertyValue
  paddingLeft?: PropertyValue
  paddingBottom?: PropertyValue
  paddingRight?: PropertyValue

  // Logical spacing
  marginInline?: PropertyValue
  marginInlineStart?: PropertyValue
  marginInlineEnd?: PropertyValue
  marginBlock?: PropertyValue
  marginBlockStart?: PropertyValue
  marginBlockEnd?: PropertyValue
  marginTrim?: string
  paddingInline?: PropertyValue
  paddingInlineStart?: PropertyValue
  paddingInlineEnd?: PropertyValue
  paddingBlock?: PropertyValue
  paddingBlockStart?: PropertyValue
  paddingBlockEnd?: PropertyValue

  // Logical inset
  insetInline?: PropertyValue
  insetInlineStart?: PropertyValue
  insetInlineEnd?: PropertyValue
  insetBlock?: PropertyValue
  insetBlockStart?: PropertyValue
  insetBlockEnd?: PropertyValue

  // Flex
  alignContent?: string
  alignItems?: string
  alignSelf?: string
  flex?: string | number
  flexBasis?: PropertyValue
  flexDirection?: string
  flexFlow?: string
  flexGrow?: NumberOrText
  flexShrink?: NumberOrText
  flexWrap?: string
  flexLineCount?: NumberOrText
  justifyContent?: string
  justifyItems?: string
  justifySelf?: string
  placeItems?: string
  placeContent?: string
  placeSelf?: string
  rowGap?: PropertyValue
  columnGap?: PropertyValue

  // Grid
  grid?: string
  gridArea?: NumberOrText
  gridAutoColumns?: PropertyValue
  gridAutoFlow?: string
  gridAutoRows?: PropertyValue
  gridColumn?: NumberOrText
  gridColumnEnd?: NumberOrText
  gridColumnGap?: PropertyValue
  gridColumnStart?: NumberOrText
  gridGap?: PropertyValue
  gridRow?: NumberOrText
  gridRowStart?: NumberOrText
  gridRowEnd?: NumberOrText
  gridRowGap?: PropertyValue
  gridTemplate?: string
  gridTemplateAreas?: string
  gridTemplateColumns?: string
  gridTemplateRows?: string

  // Positioning
  objectFit?: string
  objectPosition?: string
  order?: NumberOrText
  readingFlow?: string
  readingOrder?: NumberOrText
  opacity?: number | string
  resize?: string
  verticalAlign?: string

  // Font & text
  lineHeight?: string | number
  font?: string
  fontFamily?: string
  fontSize?: PropertyValue
  fontSizeAdjust?: NumberOrText
  fontStretch?: NumberOrText
  fontWidth?: string
  fontStyle?: string
  fontVariant?: string
  fontVariantAlternates?: string
  fontVariantCaps?: string
  fontVariantEastAsian?: string
  fontVariantEmoji?: string
  fontVariantLigatures?: string
  fontVariantNumeric?: string
  fontVariantPosition?: string
  fontWeight?: string | number
  fontKerning?: string
  fontFeatureSettings?: string
  fontLanguageOverride?: string
  fontVariationSettings?: string
  fontOpticalSizing?: string
  fontPalette?: string
  fontSynthesis?: string
  fontSynthesisWeight?: string
  fontSynthesisStyle?: string
  fontSynthesisSmallCaps?: string
  fontSynthesisPosition?: string
  textAlign?: string
  textAlignLast?: string
  textTransform?: string
  textDecoration?: string
  textDecorationColor?: Color
  textDecorationLine?: string
  textDecorationStyle?: string
  textDecorationThickness?: PropertyValue
  textDecorationSkipInk?: string
  textDecorationInset?: string
  textUnderlineOffset?: PropertyValue
  textUnderlinePosition?: string
  textEmphasis?: string
  textEmphasisColor?: Color
  textEmphasisStyle?: string
  textEmphasisPosition?: string
  letterSpacing?: PropertyValue
  wordSpacing?: PropertyValue
  textIndent?: PropertyValue
  textJustify?: string
  textOverflow?: string
  textShadow?: string
  textWrap?: string
  textWrapMode?: string
  textWrapStyle?: string
  textBox?: string
  textBoxTrim?: string
  textBoxEdge?: string
  textFit?: string
  textSpacingTrim?: string
  hangingPunctuation?: string
  textAutospace?: string
  textOrientation?: string
  textCombineUpright?: string
  textSizeAdjust?: NumberOrText
  textRendering?: string
  whiteSpace?: string
  whiteSpaceCollapse?: string
  wordBreak?: string
  wordWrap?: string
  lineBreak?: string
  unicodeBidi?: string
  baselineSource?: string
  initialLetter?: NumberOrText
  rubyAlign?: string
  rubyOverhang?: string
  rubyPosition?: string
  mathDepth?: NumberOrText
  mathShift?: string
  mathStyle?: string
  writingMode?: string
  direction?: string
  hyphens?: string
  hyphenateCharacter?: string
  hyphenateLimitChars?: NumberOrText

  // List
  listStyle?: string
  listStyleImage?: string
  listStylePosition?: string
  listStyleType?: string
  speakAs?: string

  // Background & colors
  color?: Color
  background?: string
  backgroundColor?: Color
  backgroundImage?: string
  backgroundAttachment?: string
  backgroundClip?: string
  backgroundOrigin?: string
  backgroundPosition?: string
  backgroundPositionX?: PropertyValue
  backgroundPositionY?: PropertyValue
  backgroundRepeat?: string
  backgroundSize?: string

  // Borders
  borderRadius?: PropertyValue
  borderTopRadius?: PropertyValue
  borderRightRadius?: PropertyValue
  borderBottomRadius?: PropertyValue
  borderLeftRadius?: PropertyValue
  borderTopLeftRadius?: PropertyValue
  borderTopRightRadius?: PropertyValue
  borderBottomRightRadius?: PropertyValue
  borderBottomLeftRadius?: PropertyValue
  borderStartStartRadius?: PropertyValue
  borderStartEndRadius?: PropertyValue
  borderEndStartRadius?: PropertyValue
  borderEndEndRadius?: PropertyValue
  borderBlockStartRadius?: PropertyValue
  borderBlockEndRadius?: PropertyValue
  borderInlineStartRadius?: PropertyValue
  borderInlineEndRadius?: PropertyValue
  borderShape?: string
  cornerShape?: string
  cornerTopShape?: string
  cornerRightShape?: string
  cornerBottomShape?: string
  cornerLeftShape?: string
  cornerBlockStartShape?: string
  cornerBlockEndShape?: string
  cornerInlineStartShape?: string
  cornerInlineEndShape?: string
  cornerTopLeftShape?: string
  cornerTopRightShape?: string
  cornerBottomRightShape?: string
  cornerBottomLeftShape?: string
  cornerStartStartShape?: string
  cornerStartEndShape?: string
  cornerEndStartShape?: string
  cornerEndEndShape?: string
  border?: string
  borderTop?: string
  borderBottom?: string
  borderLeft?: string
  borderRight?: string
  borderWidth?: PropertyValue
  borderXWidth?: PropertyValue
  borderYWidth?: PropertyValue
  borderTopWidth?: PropertyValue
  borderRightWidth?: PropertyValue
  borderBottomWidth?: PropertyValue
  borderLeftWidth?: PropertyValue
  borderStyle?: string
  borderXStyle?: string
  borderYStyle?: string
  borderTopStyle?: string
  borderRightStyle?: string
  borderBottomStyle?: string
  borderLeftStyle?: string
  borderColor?: Color
  borderXColor?: Color
  borderYColor?: Color
  borderTopColor?: Color
  borderRightColor?: Color
  borderBottomColor?: Color
  borderLeftColor?: Color
  borderImage?: string
  borderImageOutset?: NumberOrText
  borderImageRepeat?: string
  borderImageSlice?: NumberOrText
  borderImageSource?: string
  borderImageWidth?: NumberOrText
  borderSpacing?: PropertyValue
  borderCollapse?: string

  // Logical borders
  borderInline?: string
  borderBlock?: string
  borderInlineStart?: string
  borderInlineEnd?: string
  borderBlockStart?: string
  borderBlockEnd?: string
  borderInlineWidth?: PropertyValue
  borderInlineStartWidth?: PropertyValue
  borderInlineEndWidth?: PropertyValue
  borderBlockWidth?: PropertyValue
  borderBlockStartWidth?: PropertyValue
  borderBlockEndWidth?: PropertyValue
  borderInlineStyle?: string
  borderInlineStartStyle?: string
  borderInlineEndStyle?: string
  borderBlockStyle?: string
  borderBlockStartStyle?: string
  borderBlockEndStyle?: string
  borderInlineColor?: Color
  borderInlineStartColor?: Color
  borderInlineEndColor?: Color
  borderBlockColor?: Color
  borderBlockStartColor?: Color
  borderBlockEndColor?: Color

  // Visual effects
  backfaceVisibility?: string
  boxShadow?: string
  filter?: string
  backdropFilter?: string
  mixBlendMode?: string
  backgroundBlendMode?: string
  isolation?: string
  outline?: string
  outlineColor?: Color
  outlineOffset?: PropertyValue
  outlineStyle?: string
  outlineWidth?: PropertyValue

  // Animations
  keyframe?: string
  animation?: string
  animationName?: string
  animationDuration?: string
  animationTimingFunction?: string
  animationDelay?: string
  animationIterationCount?: string | number
  animationDirection?: string
  animationFillMode?: string
  animationPlayState?: string
  animationComposition?: string
  animationTimeline?: string
  animationRange?: string
  animationRangeStart?: string
  animationRangeEnd?: string
  scrollTimeline?: string
  scrollTimelineName?: string
  scrollTimelineAxis?: string
  viewTimeline?: string
  viewTimelineName?: string
  viewTimelineAxis?: string
  viewTimelineInset?: PropertyValue
  animationTrigger?: string
  triggerScope?: string
  timelineTrigger?: string
  timelineTriggerName?: string
  timelineTriggerSource?: string
  timelineTriggerActivationRange?: string
  timelineTriggerActivationRangeStart?: string
  timelineTriggerActivationRangeEnd?: string
  timelineTriggerActiveRange?: string
  timelineTriggerActiveRangeStart?: string
  timelineTriggerActiveRangeEnd?: string
  timelineScope?: string
  transition?: string
  transitionDelay?: string
  transitionDuration?: string
  transitionProperty?: string
  transitionTimingFunction?: string
  transitionBehavior?: string
  viewTransitionName?: string
  viewTransitionClass?: string
  viewTransitionScope?: string

  // Transform
  transform?: string
  transformOrigin?: string
  transformStyle?: string
  transformBox?: string
  translate?: string
  rotate?: string
  scale?: string | number
  willChange?: string
  offset?: string
  offsetPath?: string
  offsetDistance?: PropertyValue
  offsetRotate?: string
  offsetAnchor?: string
  offsetPosition?: string

  // Scroll
  scrollBehavior?: string
  scrollSnapType?: string
  scrollSnapAlign?: string
  scrollSnapStop?: string
  scrollMargin?: PropertyValue
  scrollMarginTop?: PropertyValue
  scrollMarginRight?: PropertyValue
  scrollMarginBottom?: PropertyValue
  scrollMarginLeft?: PropertyValue
  scrollMarginInline?: PropertyValue
  scrollMarginInlineStart?: PropertyValue
  scrollMarginInlineEnd?: PropertyValue
  scrollMarginBlock?: PropertyValue
  scrollMarginBlockStart?: PropertyValue
  scrollMarginBlockEnd?: PropertyValue
  scrollPadding?: PropertyValue
  scrollPaddingTop?: PropertyValue
  scrollPaddingRight?: PropertyValue
  scrollPaddingBottom?: PropertyValue
  scrollPaddingLeft?: PropertyValue
  scrollPaddingInline?: PropertyValue
  scrollPaddingInlineStart?: PropertyValue
  scrollPaddingInlineEnd?: PropertyValue
  scrollPaddingBlock?: PropertyValue
  scrollPaddingBlockStart?: PropertyValue
  scrollPaddingBlockEnd?: PropertyValue
  overscrollBehavior?: string
  overscrollBehaviorX?: string
  overscrollBehaviorY?: string
  overscrollBehaviorInline?: string
  overscrollBehaviorBlock?: string

  // Interaction
  cursor?: string
  pointerEvents?: string
  userSelect?: string
  touchAction?: string
  scrollbarWidth?: string
  scrollbarColor?: string
  scrollbarGutter?: string
  scrollAxisLock?: string
  scrollInitialTarget?: string
  scrollMarkerGroup?: string
  scrollTargetGroup?: string
  caretColor?: Color
  caretShape?: string
  caretAnimation?: string
  accentColor?: Color
  colorScheme?: string
  forcedColorAdjust?: string
  interactivity?: string
  interestDelay?: string
  interestDelayStart?: string
  interestDelayEnd?: string
  linkParameters?: string
  windowDrag?: string

  // Other
  captionSide?: string
  clear?: string
  clip?: string
  clipPath?: string
  content?: string
  contentVisibility?: string
  counterIncrement?: string
  counterReset?: string
  counterSet?: string
  emptyCells?: string
  zIndex?: number | string
  overflow?: string
  overflowWrap?: string
  overflowX?: string
  overflowY?: string
  overflowInline?: string
  overflowBlock?: string
  overflowAnchor?: string
  overflowClipMargin?: PropertyValue
  perspective?: PropertyValue
  perspectiveOrigin?: string
  quotes?: string
  tabSize?: string | number
  tableLayout?: string
  visibility?: string
  appearance?: string
  imageRendering?: string
  imageOrientation?: string
  objectViewBox?: string
  dynamicRangeLimit?: string

  // Masks
  mask?: string
  maskImage?: string
  maskSize?: string
  maskPosition?: string
  maskRepeat?: string
  maskOrigin?: string
  maskClip?: string
  maskComposite?: string
  maskMode?: string
  maskType?: string
  maskBorder?: string
  maskBorderOutset?: NumberOrText
  maskBorderRepeat?: string
  maskBorderSlice?: NumberOrText
  maskBorderSource?: string
  maskBorderWidth?: NumberOrText

  // Shapes
  shapeOutside?: string
  shapeMargin?: PropertyValue
  shapeImageThreshold?: string | number

  // Columns
  columnCount?: number | string
  columnWidth?: PropertyValue
  columnHeight?: PropertyValue
  columnWrap?: string
  columnRule?: string
  columnRuleWidth?: PropertyValue
  columnRuleStyle?: string
  columnRuleColor?: Color
  columnFill?: string
  columnSpan?: string
  columns?: string

  // Fragmentation
  breakBefore?: string
  breakAfter?: string
  breakInside?: string
  pageBreakBefore?: string
  pageBreakAfter?: string
  pageBreakInside?: string
  orphans?: NumberOrText
  widows?: NumberOrText
  printColorAdjust?: string
  page?: string

  // Anchor positioning
  anchorName?: string
  anchorScope?: string
  positionAnchor?: string
  positionArea?: string
  positionTry?: string
  positionTryOrder?: string
  positionTryFallbacks?: string
  positionVisibility?: string

  // SVG
  fill?: Color
  fillOpacity?: NumberOrText
  fillRule?: string
  stroke?: Color
  strokeColor?: Color
  strokeWidth?: NumberOrText
  strokeOpacity?: NumberOrText
  strokeDasharray?: NumberOrText
  strokeDashoffset?: NumberOrText
  strokeLinecap?: string
  strokeLinejoin?: string
  strokeMiterlimit?: NumberOrText
  paintOrder?: string
  vectorEffect?: string
  clipRule?: string
  shapeRendering?: string
  stopColor?: Color
  stopOpacity?: NumberOrText
  floodColor?: Color
  floodOpacity?: NumberOrText
  lightingColor?: Color
  colorInterpolation?: string
  colorRendering?: string
  colorInterpolationFilters?: string
  marker?: string
  markerStart?: string
  markerMid?: string
  markerEnd?: string
  textAnchor?: string
  dominantBaseline?: string
  alignmentBaseline?: string
  d?: string
  baselineShift?: PropertyValue
  cx?: PropertyValue
  cy?: PropertyValue
  r?: PropertyValue
  rx?: PropertyValue
  ry?: PropertyValue
  x?: PropertyValue
  y?: PropertyValue

  /**
   * A key with a hyphen is a CSS name already, and is written as it is with the
   * value you give: a custom property (`'--gap': '8px'`) or a vendor property
   * (`'-webkit-line-clamp': 3`).
   */
  [name: CssName]: PropertyValue
}

type CssName = `${string}-${string}`
type Prefixed = `${'Webkit' | 'Moz'}${string}`

// `unknown` for the names with a pattern: a responsive styles callback is handed
// a theme whose values nobody checked yet (`Record<string, unknown>`).
export type InnerTheme = {
  [K in keyof ITheme]?: K extends CssName | Prefixed ? unknown : ITheme[K] | null | undefined
}

export type Theme = {
  [K in keyof InnerTheme]?: InnerTheme[K] | (() => ITheme[K])
}
