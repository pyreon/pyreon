---
title: "Examples"
description: "127 live examples you can use on this page, each with its code, and whole example apps to read."
---

127 small examples run right on this page. Try them, then press **Show code** to see the whole file.

## Example apps

These are whole apps in the Pyreon repository. They run there together with the source of the packages, so read them for ideas and [start your own project](/docs/quickstart) with the scaffolder.

| App | What you can see in it |
| --- | --- |
| [Kanban board](https://github.com/pyreon/pyreon/tree/main/examples/kanban) | Data inside data with State Tree, drag and drop, saved in the browser |
| [Hacker News reader](https://github.com/pyreon/pyreon/tree/main/examples/hn-clone) | Many pages, live data from a public API, bookmarks, search |
| [Shared board](https://github.com/pyreon/pyreon/tree/main/examples/collab-board) | Two people change one board at the same time |
| [Islands](https://github.com/pyreon/pyreon/tree/main/examples/islands-showcase) | Six islands on one page, each one starts at a different moment |
| [App showcase](https://github.com/pyreon/pyreon/tree/main/examples/app-showcase) | One app with about 30 packages: blog, shop, chat, diagrams and more |
| [Bookshelf](https://github.com/pyreon/pyreon/tree/main/examples/lathe-bookshelf) | An app generated from an OpenAPI file |
| [Component workshop](https://github.com/pyreon/pyreon/tree/main/examples/atlas-workshop) | A component library in the Atlas workbench |
| [Today](https://github.com/pyreon/pyreon/tree/main/examples/native-showcase) | One source for web, iOS and Android (experimental) |
| [React, Preact, Vue, Solid, Svelte](https://github.com/pyreon/pyreon/tree/main/examples/compat) | Small apps written with the API of another framework |

## Shared state and effects

Explained in [Live Examples](/docs/live-examples).

### One signal in two examples: the button

<Example file="./examples/bridge-counter-button" />

### One signal in two examples: the number

<Example file="./examples/bridge-counter-readout" />

### Effect rerunning on signal change

<Example file="./examples/effects-log" />

## Accessibility

Explained in [Accessibility primitives (a11y)](/docs/a11y).

### announce() + &lt;LiveRegion&gt; + &lt;VisuallyHidden&gt;

<Example file="./examples/a11y/save-button-live-region" />

## Attrs

Explained in [Attrs](/docs/attrs).

### A .attrs() chain

<Example file="./examples/attrs/button-variant-chain" />

## Auth

Explained in [Auth](/docs/auth).

### createAttemptLimiter

<Example file="./examples/auth/attempt-limiter" />

### useOidc — a full sign-in, verified end to end

<Example file="./examples/auth/oidc-sign-in" />

### PKCE — verifier and S256 challenge

<Example file="./examples/auth/pkce-explorer" />

### createGuard and safeReturnTo

<Example file="./examples/auth/return-to-guard" />

### Signed sessions — tamper, rotate, revoke

<Example file="./examples/auth/signed-session" />

### TOTP — live codes and single-use verification

<Example file="./examples/auth/totp-live" />

## Charts

Explained in [Charts](/docs/charts), [Chart Gallery](/docs/charts-gallery).

### 100,000 points, redrawn

<Example file="./examples/charts/gallery-100k" />

### Per-datum colour

<Example file="./examples/charts/gallery-bar-colors" />

### Bar width and gaps

<Example file="./examples/charts/gallery-bar-geometry" />

### Orders by channel

<Example file="./examples/charts/gallery-bars" />

### Daily revenue with missing days

<Example file="./examples/charts/gallery-bars-time" />

### Boxplot

<Example file="./examples/charts/gallery-boxplot" />

### Calendar

<Example file="./examples/charts/gallery-calendar" />

### Candlesticks with a navigator

<Example file="./examples/charts/gallery-candlestick" />

### Chord

<Example file="./examples/charts/gallery-chord" />

### Direct labels

<Example file="./examples/charts/gallery-direct-labels" />

### Donut

<Example file="./examples/charts/gallery-donut" />

### Funnel

<Example file="./examples/charts/gallery-funnel" />

### Gantt

<Example file="./examples/charts/gallery-gantt" />

### Gauge

<Example file="./examples/charts/gallery-gauge" />

### Graph

<Example file="./examples/charts/gallery-graph" />

### Heatmap

<Example file="./examples/charts/gallery-heatmap" />

### Horizontal bars

<Example file="./examples/charts/gallery-horizontal" />

### Map with holes, selection and feature properties

<Example file="./examples/charts/gallery-map" />

### Bubble map with a size key

<Example file="./examples/charts/gallery-map-bubbles" />

### Flows along great circles

<Example file="./examples/charts/gallery-map-flows" />

### US states in Albers USA

<Example file="./examples/charts/gallery-map-us" />

### World choropleth: Equal Earth, sphere, graticule, no-data hatch, fit to a country

<Example file="./examples/charts/gallery-map-world" />

### Parallel coordinates

<Example file="./examples/charts/gallery-parallel" />

### Polar

<Example file="./examples/charts/gallery-polar" />

### Radar

<Example file="./examples/charts/gallery-radar" />

### Rank and depth, inverted

<Example file="./examples/charts/gallery-rank-inverse" />

### River

<Example file="./examples/charts/gallery-river" />

### Sankey

<Example file="./examples/charts/gallery-sankey" />

### Linear, sqrt, symlog and log x

<Example file="./examples/charts/gallery-scales" />

### Single axis

<Example file="./examples/charts/gallery-single-axis" />

### Sliding window

<Example file="./examples/charts/gallery-sliding-window" />

### Streaming

<Example file="./examples/charts/gallery-stream" />

### Sunburst

<Example file="./examples/charts/gallery-sunburst" />

### Time axis

<Example file="./examples/charts/gallery-time-axis" />

### Tree

<Example file="./examples/charts/gallery-tree" />

### Treemap

<Example file="./examples/charts/gallery-treemap" />

### Revenue against target

<Example file="./examples/charts/gallery-trend" />

### The grammar — marks as children, a Show around one

<Example file="./examples/charts/plot-grammar" />

### Marks, reactivity and formatting

<Example file="./examples/charts/plot-marks" />

### The marks that are not one value per category

<Example file="./examples/charts/plot-marks-intervals" />

### Themes — mode, palette and a live flip

<Example file="./examples/charts/plot-theme" />

## Code

Explained in [Code Editor](/docs/code).

### Signal-backed editor

<Example file="./examples/code/reactive-code-editor" />

## Coolgrid

Explained in [Coolgrid](/docs/coolgrid).

### 12-column responsive grid

<Example file="./examples/coolgrid/12-column-responsive-grid" />

## Core

Explained in [@pyreon/core](/docs/core).

### The component runs once, only the number changes

<Example file="./examples/core/component-body-runs-once-only-thunks-re-run" />

### ErrorBoundary — break shows the fallback, reset recovers

<Example file="./examples/core/core-error-boundary" />

### For — add/remove tiles, keyed reconciliation touches only that row

<Example file="./examples/core/core-for-list" />

### Show — toggle swaps the panel for the fallback

<Example file="./examples/core/core-show-toggle" />

### Switch / Match — cycle the signal, one panel shows at a time

<Example file="./examples/core/core-switch-match" />

### h() — reactive children + reactive class

<Example file="./examples/core/h-reactive-children-reactive-class" />

## Drag & Drop

Explained in [Drag & Drop](/docs/dnd).

### Drag-to-reorder with useSortable

<Example file="./examples/dnd/drag-to-reorder-usesortable-distilled" />

## Document

Explained in [Document](/docs/document).

### One document tree → many formats (markdown preview)

<Example file="./examples/document/one-document-tree-many-formats-markdown-preview" />

## Elements

Explained in [Elements](/docs/elements).

### Three-slot layout — [before] [content] [after]

<Example file="./examples/elements/three-slot-layout-before-content-after" />

## Feature

Explained in [Feature](/docs/feature).

### defineFeature — CRUD from a schema

<Example file="./examples/feature/definefeature-crud-from-a-schema" />

## Flow

Explained in [Flow](/docs/flow).

### Flow playground

<Example file="./examples/flow/flow-playground" />

### Node graph — drag, select, connect

<Example file="./examples/flow/node-graph-drag-select-connect" />

## Form

Explained in [Form](/docs/form).

### Disabled & read-only fields

<Example file="./examples/form/disabled-read-only-fields" />

### Dot-path leaf fields — per-leaf validation + nested submit payload

<Example file="./examples/form/dot-path-leaf-fields" />

### Field validation — error gating on blur

<Example file="./examples/form/field-validation-error-gating-on-blur" />

## Head

Explained in [@pyreon/head](/docs/head).

### Reactive title + meta

<Example file="./examples/head/live-title-and-meta-preview" />

## Hooks

Explained in [Hooks](/docs/hooks).

### useClickOutside — press outside to dismiss

<Example file="./examples/hooks/useclickoutside-dismiss-panel" />

### useCounter — clamped counter

<Example file="./examples/hooks/usecounter-clamped" />

### useFocus — Tab between the tiles to light them

<Example file="./examples/hooks/usefocus-ring-tiles" />

### useHover — hover to color the tiles

<Example file="./examples/hooks/usehover-color-tiles" />

### usePrevious — the previous swatch lags one step

<Example file="./examples/hooks/useprevious-lag-swatches" />

### useToggle — disclosure pattern

<Example file="./examples/hooks/usetoggle-disclosure-pattern" />

## Hotkeys

Explained in [Hotkeys](/docs/hotkeys).

### Number keys 1–4 (or a click) each toggle their tile

<Example file="./examples/hotkeys/hotkeys-key-tiles" />

### Hotkeys — keypress recorder

<Example file="./examples/hotkeys/hotkeys-keypress-recorder" />

### Arrow keys (or the pads) move the dot

<Example file="./examples/hotkeys/hotkeys-move-dot" />

## HTTP

Explained in [HTTP](/docs/http).

### Endpoints — mocked GET + POST, schema-validated

<Example file="./examples/http/mocked-crud-endpoints" />

## Translations

Explained in [i18n](/docs/i18n).

### i18n — switch locale, translate

<Example file="./examples/i18n/i18n-switch-locale-translate" />

## Kinetic

Explained in [Kinetic](/docs/kinetic).

### Animated transition — opacity + transform

<Example file="./examples/kinetic/animated-transition-opacity-transform" />

## Machine

Explained in [Machine](/docs/machine).

### State machine — only valid transitions fire

<Example file="./examples/machine/state-machine-only-valid-transitions-fire" />

### Toggle — the smallest state machine

<Example file="./examples/machine/toggle-on-off" />

### Traffic light — matches() drives the visual

<Example file="./examples/machine/traffic-light-cycle" />

## Permissions

Explained in [Permissions](/docs/permissions).

### Permissions — reactive can()

<Example file="./examples/permissions/permissions-reactive-can" />

### RBAC — a role switch lights the permitted tiles

<Example file="./examples/permissions/rbac-role-tiles" />

### Wildcard — one grant lights the whole namespace

<Example file="./examples/permissions/wildcard-grant-tiles" />

## Primitives

Explained in [@pyreon/primitives](/docs/primitives).

### Quick start

<Example file="./examples/primitives/todo-app" />

## Query

Explained in [Query](/docs/query).

### useQuery — fetch + cache by key

<Example file="./examples/query/usequery-fetch-cache-by-key" />

## Reactivity

Explained in [@pyreon/reactivity](/docs/reactivity).

### Computed — derived values

<Example file="./examples/reactivity/computed-derived-values" />

### Effects — side effects on signal change

<Example file="./examples/reactivity/effects-side-effects-on-signal-change" />

### Signals — read, write, react

<Example file="./examples/reactivity/signals-read-write-react" />

## Rich Text

Explained in [Rich Text](/docs/rich-text).

### Toolbar + word count

<Example file="./examples/rich-text/toolbar-and-word-count" />

## Rocketstyle

Explained in [Rocketstyle](/docs/rocketstyle).

### state + size + variant, live

<Example file="./examples/rocketstyle/multi-dimensional-button" />

## Router

Explained in [@pyreon/router](/docs/router).

### Router — signal-backed path matching

<Example file="./examples/router/router-signal-backed-path-matching" />

## Runtime DOM

Explained in [@pyreon/runtime-dom](/docs/runtime-dom).

### mount() + reactive children

<Example file="./examples/runtime-dom/mount-reactive-children" />

### KeepAlive keeps the bar's height across a toggle; Show resets it

<Example file="./examples/runtime-dom/runtime-keepalive-vs-show" />

## Rx

Explained in [Rx](/docs/rx).

### rx — aggregation (sum / avg / max)

<Example file="./examples/rx/rx-aggregation-sum-avg-max" />

### rx — composable reactive pipeline

<Example file="./examples/rx/rx-composable-reactive-pipeline" />

### map — the derived row stays twice the source, automatically

<Example file="./examples/rx/rx-map-derived-bars" />

### pipe — filter then map in one computed; green bars appear as values cross the threshold

<Example file="./examples/rx/rx-pipe-filter-bars" />

## State Tree

Explained in [State Tree](/docs/state-tree).

### Actions — next/back light the tiles, the view glows when complete

<Example file="./examples/state-tree/st-model-progress-tiles" />

### Views — the derived bar stays twice the state bar

<Example file="./examples/state-tree/st-model-views-bars" />

### State tree — history & undo

<Example file="./examples/state-tree/state-tree-history-undo" />

## Storage

Explained in [Storage](/docs/storage).

### Reactive Storage

<Example file="./examples/storage/reactive-storage" />

## Store

Explained in [Store](/docs/store).

### Counter store — signals + derived

<Example file="./examples/store/counter-store-signals-derived" />

### Singleton — two panels, one store, bars grow together

<Example file="./examples/store/global-shared-store" />

### Per-field writes — store.r.set() recolors the swatch

<Example file="./examples/store/store-color-channels" />

### Todo store — list + derived count

<Example file="./examples/store/todo-store-list-derived-count" />

## Styler

Explained in [Styler](/docs/styler).

### Fixed colours, live text size

<Example file="./examples/styler/dynamic-styling" />

## Styling

Explained in [Style your app](/docs/guides/style-your-app).

### A button that changes its style on a click

<Example file="./examples/styling/like-button" />

## Sync

Explained in [Sync](/docs/sync).

### Synced list (CRDT) — a synced value is a signal

<Example file="./examples/sync/synced-list-crdt" />

## Table

Explained in [Table](/docs/table).

### Sortable Table

<Example file="./examples/table/sortable-table" />

## Toast

Explained in [Toast](/docs/toast).

### Toast Notifications

<Example file="./examples/toast/toast-notifications" />

## Build a todo app

Explained in [Build a Real App in 30 Minutes](/docs/build-an-app).

### Step 1: a list

<Example file="./examples/tutorial/todo-1-list" />

### Step 2: add a todo

<Example file="./examples/tutorial/todo-2-add" />

### Step 3: mark it as done

<Example file="./examples/tutorial/todo-3-toggle" />

### Step 4: count what is left

<Example file="./examples/tutorial/todo-4-counts" />

### Step 5: filter the list

<Example file="./examples/tutorial/todo-5-filter" />

### The finished app

<Example file="./examples/tutorial/todo-app" />

## UI Core

Explained in [UI Core](/docs/ui-core).

### Theme Mode Provider

<Example file="./examples/ui-core/theme-mode-provider" />

## Unistyle

Explained in [Unistyle](/docs/unistyle).

### Live Breakpoint Detection

<Example file="./examples/unistyle/live-breakpoint-detection" />

## URL State

Explained in [URL State](/docs/url-state).

### URL-synced State

<Example file="./examples/url-state/url-synced-state" />

## Validate

Explained in [Validate — validator + Standard Schema DX](/docs/validate).

### withField + parseReactive

<Example file="./examples/validate/reactive-parse-with-field-metadata" />

## Validation

Explained in [Validation](/docs/validation).

### Field Validation

<Example file="./examples/validation/field-validation" />

## Virtual

Explained in [Virtual](/docs/virtual).

### Virtual Scrolling (10,000 rows)

<Example file="./examples/virtual/virtual-scrolling-10-000-rows" />
