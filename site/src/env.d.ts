/// <reference types="vite/client" />

// svelte-check 4.7 on TypeScript 6 does not resolve a .svelte import to its file, so the module is declared.
declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component;
  export default component;
}
