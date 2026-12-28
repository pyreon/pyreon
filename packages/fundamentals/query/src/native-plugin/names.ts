/** The plugin's registered name (also the namespace of its file state). */
export const QUERY_PLUGIN_NAME = '@pyreon/query'

/** Declaration types the plugin's recognizers return (keys of its `decls`). */
export const QUERY_TYPE = 'query'
export const STREAM_TYPE = 'stream'
export const QUERY_CLIENT_TYPE = 'query-client'
export const MUTATION_TYPE = 'mutation'
export const INFINITE_QUERY_TYPE = 'infinite-query'

/** The container's name of a field: `pending`, the name every Pyreon source has, is TanStack's `isPending` there. */
export const containerField = (field: string): string => (field === 'pending' ? 'isPending' : field)
