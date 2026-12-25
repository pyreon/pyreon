import { useStorage } from '@pyreon/storage'
import { defineStore } from '@pyreon/store'
import * as query from '../index'
import { together } from './reset-together'

together('storage imported first', { useStorage, defineStore, query })
