/// <reference path="./node_modules/@zeppos/zml/zml.d.ts" />

declare function AppSideService(options: unknown): void

declare function AppSettingsPage(options: {
  build: (props: any) => unknown
}): void

declare function View(
  props: Record<string, unknown>,
  children?: unknown[]
): unknown

declare function Text(
  props: Record<string, unknown>,
  content?: string
): unknown

declare function TextInput(
  props: Record<string, unknown>,
  content?: unknown
): unknown

declare function Button(
  props: Record<string, unknown>,
  content?: unknown
): unknown

declare function Section(
  props: Record<string, unknown>,
  children?: unknown[]
): unknown

declare function Toast(props: Record<string, unknown>): unknown

declare module 'zosLoader:*'

declare module '@zos/media' {
  export const id: { RECORDER: number }
  export const codec: { OPUS: number }

  export interface Recorder {
    event: { START: string | number; STOP: string | number }
    setFormat(format: number, options: { target_file: string }): void
    start(): void
    stop(): void
    getStatus(): number
    addEventListener(event: string | number, callback: (result?: boolean) => void): void
  }

  export function create(idValue: number): Recorder
}

declare interface BufferLike {
  readonly length: number
  subarray(start: number, end?: number): BufferLike
  toString(encoding?: string): string
}

declare const Buffer: {
  from(data: ArrayBuffer | Uint8Array | string, encoding?: string): BufferLike
  concat(list: BufferLike[], totalLength?: number): BufferLike
}

declare interface SideFetchResponse {
  status?: number
  body?: unknown
  [key: string]: unknown
}

declare function fetch(input: string): Promise<SideFetchResponse>
declare function fetch(options: {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string
}): Promise<SideFetchResponse>

declare function setTimeout(callback: () => void, delay?: number): number
declare function clearTimeout(id: number): void
declare function setInterval(callback: () => void, delay?: number): number
declare function clearInterval(id: number): void
