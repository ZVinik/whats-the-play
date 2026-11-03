// jsdom has no ResizeObserver, which Board's bind:clientWidth needs; a stub that never fires is enough, since the
// binding also reads the size once when it mounts.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
