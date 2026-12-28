/** The orders page prerendered: one file for every address of it. */
import Orders, { loader as loadOrders, search as ordersSearch } from './index'

export const renderMode = 'ssg'
export const search = ordersSearch
export const loader = loadOrders

export default Orders
