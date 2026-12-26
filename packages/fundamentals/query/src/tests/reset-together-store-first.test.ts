import * as query from '../index'
import { defineStore } from '@pyreon/store'
import { useStorage } from '@pyreon/storage'
import { together } from './reset-together'

together('storage imported last', { useStorage, defineStore, query })
