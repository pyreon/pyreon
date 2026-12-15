/**
 * @pyreon/charts map geometry vs d3-geo (+ topojson-client): projecting points, and projecting and fitting the world.
 *
 * Run: `bun run bench:geo` (JavaScriptCore). Measurement contract: `scripts/bench/rivals-harness.ts` (fresh process
 * per op x arm x round, rotated order, CI95 over processes, correctness gate before timing, NODE_ENV=production, no
 * forced GC). Never run concurrently with another bench.
 *
 * Gate: Equal Earth on 1,000 points equals d3's to 1e-9 (d3's y axis points down), and both fits of Natural Earth
 * 1:110m into the same padded 960 x 500 box cover the same extent to 0.01 px over the same 177 countries.
 *
 * The world op is matched to what Pyreon's layout produces per country: projected outer rings, a centroid and a
 * bounding box. The d3 arm decodes the TopoJSON with topojson-client, fits with `fitExtent`, collects every projected
 * ring through a `geoPath` context (no string formatting on either side), and asks `path.centroid` and `path.bounds`
 * per feature. Pyreon also builds hole-bridged fill rings per country, which the d3 arm does not: Pyreon does more.
 * A second d3 arm turns resampling off and projects once after the fit, which is the like-for-like comparison.
 * d3 resamples long edges adaptively (default precision 0.5 px) and clips at the antimeridian; Pyreon cuts rings at
 * the projection seam.
 */
import { geoEqualEarth, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import world from '../../charts-maps/src/world-110m'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { layoutGeo, projectLonLat } from '../src/engine'

type Id = 'pyreon' | 'd3-geo' | 'd3-lean'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: '@pyreon/charts engine' },
  { id: 'd3-geo', label: 'd3-geo + topojson-client', pkg: 'd3-geo' },
  { id: 'd3-lean', label: 'd3-geo, no resampling, one pass', pkg: 'd3-geo' },
]

const BOX = { x: 0, y: 0, w: 960, h: 500 }
const PAD = 4
const POINTS = Array.from({ length: 1000 }, (_, i) => [((i * 137.508) % 360) - 180, ((i * 61.803) % 170) - 85] as const)
let sink = 0

interface World {
  rings: number
  extent: [number, number, number, number]
}

function pyreonWorld(): World {
  const layout = layoutGeo(world, BOX)
  let rings = 0
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]

  for (const r of layout.regions) {
    rings += r.rings.length
    x0 = Math.min(x0, r.bbox.x)
    y0 = Math.min(y0, r.bbox.y)
    x1 = Math.max(x1, r.bbox.x + r.bbox.w)
    y1 = Math.max(y1, r.bbox.y + r.bbox.h)
    sink += r.centroid.x
  }

  return { rings, extent: [x0, y0, x1, y1] }
}

function d3World(): World {
  const topology = world.data as unknown as Topology
  const fc = feature(topology, topology.objects[world.object] as never) as unknown as GeoJSON.FeatureCollection
  const projection = geoEqualEarth().fitExtent([[PAD, PAD], [BOX.w - PAD, BOX.h - PAD]], fc)
  const rings: Array<Array<[number, number]>> = []
  let ring: Array<[number, number]> = []
  const context = {
    moveTo(x: number, y: number) {
      ring = [[x, y]]
      rings.push(ring)
    },
    lineTo(x: number, y: number) {
      ring.push([x, y])
    },
    closePath() {},
    arc() {},
    rect() {},
  }
  const collect = geoPath(projection, context as never)
  const measure = geoPath(projection)
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]

  for (const f of fc.features) {
    collect(f)
    sink += measure.centroid(f)[0]
    const [[a, b], [c, d]] = measure.bounds(f)

    x0 = Math.min(x0, a)
    y0 = Math.min(y0, b)
    x1 = Math.max(x1, c)
    y1 = Math.max(y1, d)
  }

  return { rings: rings.length, extent: [x0, y0, x1, y1] }
}

/**
 * d3 doing only what Pyreon's layout does: adaptive resampling off (`precision(0)`), each country projected once after the
 * fit, and the centroid and bounds taken from those rings instead of two more `geoPath` passes.
 */
function d3LeanWorld(): World {
  const topology = world.data as unknown as Topology
  const fc = feature(topology, topology.objects[world.object] as never) as unknown as GeoJSON.FeatureCollection
  const projection = geoEqualEarth().precision(0).fitExtent([[PAD, PAD], [BOX.w - PAD, BOX.h - PAD]], fc)
  let ring: Array<[number, number]> = []
  let own: Array<Array<[number, number]>> = []
  const collect = geoPath(projection, {
    moveTo(x: number, y: number) {
      ring = [[x, y]]
      own.push(ring)
    },
    lineTo(x: number, y: number) {
      ring.push([x, y])
    },
    closePath() {},
    arc() {},
    rect() {},
  } as never)
  let rings = 0
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]

  for (const f of fc.features) {
    own = []
    collect(f)
    rings += own.length
    let [area, cx] = [0, 0]

    for (const r of own) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [ax, ay] = r[j] as [number, number]
        const [bx, by] = r[i] as [number, number]
        const cross = ax * by - bx * ay

        area += cross
        cx += (ax + bx) * cross
        x0 = Math.min(x0, bx)
        y0 = Math.min(y0, by)
        x1 = Math.max(x1, bx)
        y1 = Math.max(y1, by)
      }
    }
    sink += area === 0 ? 0 : cx / (3 * area)
  }

  return { rings, extent: [x0, y0, x1, y1] }
}

const WORLD: Record<Id, () => World> = { pyreon: pyreonWorld, 'd3-geo': d3World, 'd3-lean': d3LeanWorld }

await runRivalBench<Id>({
  title: '@pyreon/charts map geometry vs d3-geo (Equal Earth, Natural Earth 1:110m)',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  gate: () => {
    const unit = geoEqualEarth().scale(1).translate([0, 0])

    for (const [lon, lat] of POINTS) {
      const a = projectLonLat(lon, lat, 'equalEarth')
      const b = unit([lon, lat]) as [number, number]

      if (Math.abs(a.x - b[0]) > 1e-9 || Math.abs(a.y + b[1]) > 1e-9) throw new Error(`[Pyreon] bench correctness: Equal Earth differs from d3 at ${lon},${lat}`)
    }
    const p = pyreonWorld()

    for (const id of ['d3-geo', 'd3-lean'] as const) {
      const d = WORLD[id]()

      p.extent.forEach((v, i) => {
        if (Math.abs(v - (d.extent[i] as number)) > 0.01) throw new Error(`[Pyreon] bench correctness: fitted extents differ (${p.extent} vs ${id} ${d.extent})`)
      })
    }
  },
  footnotes: [
    'Projection: identical to 1e-9 on 1,000 points (gate). Fit: identical extent to 0.01 px over the same 177 countries (gate).',
    'World op: d3 decodes TopoJSON with topojson-client inside the timed call, as Pyreon resolves the TopoJSON inside layoutGeo; d3 collects rings through a geoPath context and adds path.centroid + path.bounds per country; Pyreon additionally builds hole-bridged fill rings (more work).',
    'd3 resamples adaptively (precision 0.5 px) and clips at the antimeridian; Pyreon cuts rings at the seam. Both are each library\'s default behaviour, so the d3-geo arm buys smoother long edges with its time. The lean arm is the like-for-like one: no resampling, one projection pass after the fit.',
  ],
  ops: {
    'project a point (Equal Earth)': {
      iters: 2_000,
      divide: POINTS.length,
      skip: { 'd3-lean': 'same projection call as the d3-geo arm' },
      make: (id) => {
        if (id === 'pyreon') {
          return () => {
            for (const [lon, lat] of POINTS) sink += projectLonLat(lon, lat, 'equalEarth').x
          }
        }
        const unit = geoEqualEarth().scale(1).translate([0, 0])

        return () => {
          for (const [lon, lat] of POINTS) sink += (unit([lon, lat]) as [number, number])[0]
        }
      },
    },
    'project and fit the world (177 countries)': {
      // One call lays out the whole world (milliseconds): a short warm-up, few calls per window.
      iters: 30,
      warmup: 30,
      make: (id) => () => void (sink += WORLD[id]().rings),
    },
  },
})
