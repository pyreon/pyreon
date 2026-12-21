import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/dnd
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export type {
  DragData,
  DragPreview,
  DragPreviewOptions,
  DropEdge,
  DropLocation,
  SortableAnnouncement,
  SortableMessages,
  UseDraggableOptions,
  UseDraggableResult,
  UseDroppableOptions,
  UseDroppableResult,
  UseSortableOptions,
  UseSortableResult,
} from './types'

export type { UseDragMonitorOptions, UseDragMonitorResult } from './use-drag-monitor'
export { useDragMonitor } from './use-drag-monitor'

export { dragPreview } from './drag-preview'
export { useDraggable } from './use-draggable'
export { useDroppable } from './use-droppable'
export type { FileRejectReason, UseFileDropOptions, UseFileDropResult } from './use-file-drop'
export { useFileDrop } from './use-file-drop'
export { defaultSortableMessages, useSortable } from './use-sortable'
