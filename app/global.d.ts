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

declare module 'zosLoader:*'
